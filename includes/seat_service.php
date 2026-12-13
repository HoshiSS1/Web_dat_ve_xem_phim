<?php
// includes/seat_service.php

declare(strict_types=1);

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/helpers.php';

// Cấu hình giữ ghế tạm (5 phút), tối đa 8 ghế/lượt, hủy trước giờ chiếu 120 phút
define('SEAT_HOLD_DURATION_SECONDS', 300);
define('MAX_HOLD_SEATS_PER_USER', 8);
define('MIN_MINUTES_BEFORE_SHOWTIME_TO_CANCEL', 120);

// Xóa các bản ghi giữ ghế tạm đã quá hạn
function cleanupExpiredSeatHolds(PDO $pdo): int
{
    $stmt = $pdo->prepare('DELETE FROM seat_holds WHERE expires_at <= NOW()');
    $stmt->execute();

    return $stmt->rowCount();
}

// Tính đơn giá vé theo loại ghế và khung giờ suất chiếu
function calculatePrice(PDO $pdo, string $seatType, string $startTime, float $basePrice = 65000.0): float
{
    $timeSlot = getTimeSlotFromDateTime($startTime);

    $stmt = $pdo->prepare('
        SELECT price
        FROM price_rules
        WHERE seat_type = :seat_type AND time_slot = :time_slot
        LIMIT 1
    ');
    $stmt->execute([
        ':seat_type' => $seatType,
        ':time_slot' => $timeSlot,
    ]);
    $priceVal = $stmt->fetchColumn();

    if ($priceVal !== false) {
        return (float)$priceVal;
    }

    return match ($seatType) {
        'vip'    => $basePrice + 15000.0,
        'couple' => $basePrice * 2.0,
        default  => $basePrice,
    };
}

// Lấy bảng giá 3 loại ghế cho một suất chiếu
function calculateShowtimeSeatPrices(PDO $pdo, string $startTime, float $basePrice = 65000.0): array
{
    $timeSlot = getTimeSlotFromDateTime($startTime);
    $timeSlotLabel = getTimeSlotLabel($timeSlot);

    $prices = [
        'standard' => calculatePrice($pdo, 'standard', $startTime, $basePrice),
        'vip'      => calculatePrice($pdo, 'vip', $startTime, $basePrice),
        'couple'   => calculatePrice($pdo, 'couple', $startTime, $basePrice),
    ];

    return [
        'time_slot'       => $timeSlot,
        'time_slot_label' => $timeSlotLabel,
        'prices'          => $prices,
    ];
}

// Lấy thông tin suất chiếu và sơ đồ trạng thái từng ghế
function getShowtimeSeatMap(PDO $pdo, int $showtimeId, ?int $currentUserId): array
{
    cleanupExpiredSeatHolds($pdo);

    $stStmt = $pdo->prepare("
        SELECT
            st.id AS showtime_id,
            st.movie_id,
            st.room_id,
            st.start_time,
            st.end_time,
            st.base_price,
            st.status AS showtime_status,
            m.title AS movie_title,
            m.genre AS movie_genre,
            m.duration_minutes,
            m.age_rating,
            m.poster_url,
            m.status AS movie_status,
            r.name AS room_name,
            r.total_rows,
            r.total_cols,
            r.screen_type,
            r.status AS room_status
        FROM showtimes st
        INNER JOIN movies m ON m.id = st.movie_id
        INNER JOIN rooms r ON r.id = st.room_id
        WHERE st.id = :showtime_id
        LIMIT 1
    ");
    $stStmt->execute([':showtime_id' => $showtimeId]);
    $showtime = $stStmt->fetch();

    if (!$showtime) {
        sendJson(false, 'Không tìm thấy thông tin suất chiếu này. Mời bạn quay về trang chủ để xem lịch chiếu mới nhất.', [], 404);
    }

    if ($showtime['showtime_status'] !== 'scheduled' || $showtime['room_status'] !== 'active' || $showtime['movie_status'] === 'ended') {
        sendJson(false, 'Suất chiếu hoặc phòng chiếu này hiện tạm ngưng phục vụ. Mời bạn chọn một suất chiếu khác trong lịch chiếu.', [], 400);
    }

    if (strtotime((string)$showtime['start_time']) <= time()) {
        sendJson(false, 'Suất chiếu này đã đến giờ chiếu nên hệ thống ngừng nhận chọn ghế. Mời bạn quay lại lịch chiếu để chọn suất tiếp theo.', [], 400);
    }

    $priceInfo = calculateShowtimeSeatPrices(
        $pdo,
        (string)$showtime['start_time'],
        (float)$showtime['base_price']
    );
    $seatPrices = $priceInfo['prices'];

    $seatSql = "
        SELECT
            s.id AS seat_id,
            s.seat_row,
            s.seat_col,
            s.seat_code,
            s.seat_type,
            s.is_active,
            bs.id AS booked_record_id,
            sh.user_id AS held_by_user_id,
            sh.expires_at AS hold_expires_at,
            GREATEST(0, TIMESTAMPDIFF(SECOND, NOW(), sh.expires_at)) AS remaining_seconds
        FROM seats s
        LEFT JOIN booking_seats bs
            ON bs.seat_id = s.id
            AND bs.showtime_id = :showtime_id_booked
        LEFT JOIN seat_holds sh
            ON sh.seat_id = s.id
            AND sh.showtime_id = :showtime_id_held
            AND sh.expires_at > NOW()
        WHERE s.room_id = :room_id
        ORDER BY s.seat_row ASC, s.seat_col ASC
    ";

    $seatStmt = $pdo->prepare($seatSql);
    $seatStmt->execute([
        ':showtime_id_booked' => $showtimeId,
        ':showtime_id_held'   => $showtimeId,
        ':room_id'            => (int)$showtime['room_id'],
    ]);
    $rawSeats = $seatStmt->fetchAll();

    $seats = [];
    $myHeldSeats = [];
    $myMaxRemainingSeconds = 0;
    $myTotalAmount = 0.0;

    $counts = [
        'available'  => 0,
        'held_other' => 0,
        'held_me'    => 0,
        'booked'     => 0,
    ];

    foreach ($rawSeats as $row) {
        $seatId   = (int)$row['seat_id'];
        $seatType = (string)$row['seat_type'];
        $price    = $seatPrices[$seatType] ?? $seatPrices['standard'];

        $isBooked     = ($row['booked_record_id'] !== null) || ((int)$row['is_active'] === 0);
        $heldByUserId = ($row['held_by_user_id'] !== null) ? (int)$row['held_by_user_id'] : null;
        $isHeldByMe   = ($currentUserId !== null && $heldByUserId === $currentUserId);

        if ($isBooked) {
            $status = 'booked';
            $counts['booked']++;
        } elseif ($heldByUserId !== null) {
            $status = 'held';
            if ($isHeldByMe) {
                $counts['held_me']++;
            } else {
                $counts['held_other']++;
            }
        } else {
            $status = 'available';
            $counts['available']++;
        }

        $remainingSec = (int)($row['remaining_seconds'] ?? 0);

        $seatItem = [
            'seat_id'           => $seatId,
            'seat_row'          => (string)$row['seat_row'],
            'seat_col'          => (int)$row['seat_col'],
            'seat_code'         => (string)$row['seat_code'],
            'seat_type'         => $seatType,
            'price'             => $price,
            'status'            => $status,
            'is_mine'           => $isHeldByMe,
            'remaining_seconds' => $remainingSec,
        ];

        $seats[] = $seatItem;

        if ($isHeldByMe) {
            $myHeldSeats[] = $seatItem;
            $myTotalAmount += $price;
            if ($remainingSec > $myMaxRemainingSeconds) {
                $myMaxRemainingSeconds = $remainingSec;
            }
        }
    }

    return [
        'showtime' => [
            'showtime_id'      => (int)$showtime['showtime_id'],
            'movie_id'         => (int)$showtime['movie_id'],
            'movie_title'      => (string)$showtime['movie_title'],
            'movie_genre'      => (string)$showtime['movie_genre'],
            'duration_minutes' => (int)$showtime['duration_minutes'],
            'age_rating'       => (string)$showtime['age_rating'],
            'poster_url'       => (string)$showtime['poster_url'],
            'room_id'          => (int)$showtime['room_id'],
            'room_name'        => (string)$showtime['room_name'],
            'total_rows'       => (int)$showtime['total_rows'],
            'total_cols'       => (int)$showtime['total_cols'],
            'screen_type'      => (string)$showtime['screen_type'],
            'start_time'       => (string)$showtime['start_time'],
            'end_time'         => (string)$showtime['end_time'],
            'show_date'        => date('d/m/Y', strtotime((string)$showtime['start_time'])),
            'start_clock'      => date('H:i', strtotime((string)$showtime['start_time'])),
            'end_clock'        => date('H:i', strtotime((string)$showtime['end_time'])),
            'time_slot'        => $priceInfo['time_slot'],
            'time_slot_label'  => $priceInfo['time_slot_label'],
            'prices'           => $seatPrices,
        ],
        'seats'                 => $seats,
        'counts'                => $counts,
        'my_held_seats'         => $myHeldSeats,
        'my_total_amount'       => $myTotalAmount,
        'my_remaining_seconds'  => $myMaxRemainingSeconds,
        'hold_duration_seconds' => SEAT_HOLD_DURATION_SECONDS,
    ];
}

// Giữ ghế tạm 5 phút trong transaction (khóa dòng chống chọn trùng)
function holdSeatWithTransaction(PDO $pdo, int $showtimeId, int $seatId, int $userId): array
{
    try {
        $pdo->beginTransaction();

        // Khóa dòng ghế, suất chiếu, phòng chiếu và phim
        $seatCheckStmt = $pdo->prepare("
            SELECT s.id, s.seat_code, s.is_active, st.start_time, st.status AS showtime_status,
                   r.status AS room_status, m.status AS movie_status
            FROM seats s
            INNER JOIN showtimes st ON st.room_id = s.room_id
            INNER JOIN rooms r ON r.id = st.room_id
            INNER JOIN movies m ON m.id = st.movie_id
            WHERE st.id = :showtime_id AND s.id = :seat_id
            FOR UPDATE
        ");
        $seatCheckStmt->execute([
            ':showtime_id' => $showtimeId,
            ':seat_id'     => $seatId,
        ]);
        $seatRow = $seatCheckStmt->fetch();

        if (!$seatRow) {
            $pdo->rollBack();
            return [
                'success'     => false,
                'message'     => 'Ghế hoặc suất chiếu không hợp lệ.',
                'status_code' => 404,
            ];
        }

        if (
            (int)$seatRow['is_active'] !== 1 ||
            $seatRow['showtime_status'] !== 'scheduled' ||
            $seatRow['room_status'] !== 'active' ||
            $seatRow['movie_status'] === 'ended'
        ) {
            $pdo->rollBack();
            return [
                'success'     => false,
                'message'     => 'Suất chiếu hoặc phòng chiếu này hiện tạm ngưng phục vụ. Mời bạn chọn một suất chiếu khác trong lịch chiếu.',
                'status_code' => 400,
            ];
        }

        if (strtotime((string)$seatRow['start_time']) <= time()) {
            $pdo->rollBack();
            return [
                'success'     => false,
                'message'     => 'Suất chiếu này đã đến giờ chiếu nên hệ thống ngừng nhận chọn ghế. Mời bạn quay lại lịch chiếu để chọn suất tiếp theo.',
                'status_code' => 400,
            ];
        }

        $seatCode = (string)$seatRow['seat_code'];

        // Kiểm tra ghế đã được đặt chưa
        $bookedStmt = $pdo->prepare("
            SELECT id
            FROM booking_seats
            WHERE showtime_id = :showtime_id AND seat_id = :seat_id
            LIMIT 1
            FOR UPDATE
        ");
        $bookedStmt->execute([
            ':showtime_id' => $showtimeId,
            ':seat_id'     => $seatId,
        ]);

        if ($bookedStmt->fetch()) {
            $pdo->rollBack();
            return [
                'success'     => false,
                'message'     => "Ghế {$seatCode} vừa được đặt mua thành công. Sơ đồ đã được làm mới, mời bạn chọn một ghế trống khác.",
                'status_code' => 409,
            ];
        }

        // Xóa giữ ghế hết hạn và kiểm tra xem ghế đang bị ai giữ không
        $cleanStmt = $pdo->prepare("
            DELETE FROM seat_holds
            WHERE showtime_id = :showtime_id
              AND seat_id = :seat_id
              AND expires_at <= NOW()
        ");
        $cleanStmt->execute([
            ':showtime_id' => $showtimeId,
            ':seat_id'     => $seatId,
        ]);

        $holdCheckStmt = $pdo->prepare("
            SELECT id, user_id, expires_at
            FROM seat_holds
            WHERE showtime_id = :showtime_id AND seat_id = :seat_id
            LIMIT 1
            FOR UPDATE
        ");
        $holdCheckStmt->execute([
            ':showtime_id' => $showtimeId,
            ':seat_id'     => $seatId,
        ]);
        $existingHold = $holdCheckStmt->fetch();

        if ($existingHold) {
            if ((int)$existingHold['user_id'] !== $userId) {
                $pdo->rollBack();
                return [
                    'success'     => false,
                    'message'     => "Ghế {$seatCode} đang được một khách khác giữ tạm trong 5 phút. Mời bạn chọn ghế trống khác trên sơ đồ.",
                    'status_code' => 409,
                ];
            }

            $renewStmt = $pdo->prepare("
                UPDATE seat_holds
                SET held_at = NOW(),
                    expires_at = DATE_ADD(NOW(), INTERVAL :seconds SECOND)
                WHERE user_id = :user_id AND showtime_id = :showtime_id
            ");
            $renewStmt->execute([
                ':seconds'     => SEAT_HOLD_DURATION_SECONDS,
                ':user_id'     => $userId,
                ':showtime_id' => $showtimeId,
            ]);

            $pdo->commit();
            return [
                'success'     => true,
                'message'     => "Đã gia hạn thời gian giữ ghế {$seatCode} thêm 5 phút. Mời bạn tiếp tục hoàn tất đặt vé.",
                'status_code' => 200,
            ];
        }

        // Kiểm tra giới hạn số ghế giữ tối đa mỗi lượt
        $countMyHoldsStmt = $pdo->prepare("
            SELECT COUNT(*)
            FROM seat_holds
            WHERE showtime_id = :showtime_id
              AND user_id = :user_id
              AND expires_at > NOW()
        ");
        $countMyHoldsStmt->execute([
            ':showtime_id' => $showtimeId,
            ':user_id'     => $userId,
        ]);
        $currentHoldCount = (int)$countMyHoldsStmt->fetchColumn();

        if ($currentHoldCount >= MAX_HOLD_SEATS_PER_USER) {
            $pdo->rollBack();
            return [
                'success'     => false,
                'message'     => 'Mỗi lượt đặt hỗ trợ giữ tối đa ' . MAX_HOLD_SEATS_PER_USER . ' ghế cùng lúc. Bạn hãy thanh toán các ghế hiện tại trước hoặc bỏ bớt 1 ghế để đổi vị trí.',
                'status_code' => 422,
            ];
        }

        // Thêm bản ghi giữ ghế và đồng bộ thời hạn 5 phút cho các ghế đang giữ
        $insertHoldStmt = $pdo->prepare("
            INSERT INTO seat_holds (showtime_id, seat_id, user_id, held_at, expires_at)
            VALUES (
                :showtime_id,
                :seat_id,
                :user_id,
                NOW(),
                DATE_ADD(NOW(), INTERVAL :seconds SECOND)
            )
        ");
        $insertHoldStmt->execute([
            ':showtime_id' => $showtimeId,
            ':seat_id'     => $seatId,
            ':user_id'     => $userId,
            ':seconds'     => SEAT_HOLD_DURATION_SECONDS,
        ]);

        $syncExpiresStmt = $pdo->prepare("
            UPDATE seat_holds
            SET expires_at = DATE_ADD(NOW(), INTERVAL :seconds SECOND)
            WHERE showtime_id = :showtime_id AND user_id = :user_id
        ");
        $syncExpiresStmt->execute([
            ':seconds'     => SEAT_HOLD_DURATION_SECONDS,
            ':showtime_id' => $showtimeId,
            ':user_id'     => $userId,
        ]);

        $pdo->commit();

        return [
            'success'     => true,
            'message'     => "Đã giữ ghế {$seatCode} cho bạn trong 5 phút. Bạn có thể chọn thêm ghế khác hoặc bấm Tiếp tục xác nhận vé.",
            'status_code' => 200,
        ];
    } catch (PDOException $pdoEx) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }

        if ((string)$pdoEx->getCode() === '23000') {
            return [
                'success'     => false,
                'message'     => 'Ghế này vừa có khách khác chạm chọn trước trong tích tắc. Sơ đồ đã được cập nhật, mời bạn chọn ghế trống kế bên.',
                'status_code' => 409,
            ];
        }

        throw $pdoEx;
    }
}

// Nhả 1 ghế đang giữ của người dùng hiện tại
function releaseSeatWithTransaction(PDO $pdo, int $showtimeId, int $seatId, int $userId): array
{
    try {
        $pdo->beginTransaction();

        $delStmt = $pdo->prepare("
            DELETE FROM seat_holds
            WHERE showtime_id = :showtime_id
              AND seat_id = :seat_id
              AND user_id = :user_id
        ");
        $delStmt->execute([
            ':showtime_id' => $showtimeId,
            ':seat_id'     => $seatId,
            ':user_id'     => $userId,
        ]);

        $pdo->commit();

        return [
            'success'     => true,
            'message'     => 'Đã bỏ chọn ghế vừa nhấn. Bạn có thể chọn vị trí khác trên sơ đồ.',
            'status_code' => 200,
        ];
    } catch (PDOException $pdoEx) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $pdoEx;
    }
}

// Nhả toàn bộ ghế đang giữ của người dùng trong một suất chiếu
function releaseAllMySeatsInShowtime(PDO $pdo, int $showtimeId, int $userId): int
{
    $stmt = $pdo->prepare("
        DELETE FROM seat_holds
        WHERE showtime_id = :showtime_id AND user_id = :user_id
    ");
    $stmt->execute([
        ':showtime_id' => $showtimeId,
        ':user_id'     => $userId,
    ]);

    return $stmt->rowCount();
}

// Sinh mã vé duy nhất theo định dạng CG-YYYYMMDD-XXXXXX
function generateUniqueBookingCode(PDO $pdo): string
{
    $datePart = date('Ymd');
    $checkStmt = $pdo->prepare('SELECT id FROM bookings WHERE booking_code = :code LIMIT 1');

    do {
        $randomHex = strtoupper(bin2hex(random_bytes(3)));
        $code = "CG-{$datePart}-{$randomHex}";
        $checkStmt->execute([':code' => $code]);
    } while ($checkStmt->fetch());

    return $code;
}

// Xác nhận đặt vé trong 1 transaction: kiểm tra giữ ghế, tính giá phía server, tạo đơn và giải phóng seat_holds
function confirmBookingWithTransaction(
    PDO $pdo,
    int $showtimeId,
    int $userId,
    string $paymentMethod = 'SIMULATED_QR',
    array $expectedSeatIds = []
): array {
    $allowedMethods = ['SIMULATED_QR', 'SIMULATED_MOMO', 'SIMULATED_ATM'];
    if (!in_array($paymentMethod, $allowedMethods, true)) {
        $paymentMethod = 'SIMULATED_QR';
    }

    try {
        $pdo->beginTransaction();

        // Khóa và kiểm tra trạng thái suất chiếu, phòng chiếu, phim
        $stStmt = $pdo->prepare("
            SELECT st.id, st.movie_id, st.room_id, st.start_time, st.end_time, st.base_price, st.status,
                   r.status AS room_status, m.status AS movie_status
            FROM showtimes st
            INNER JOIN rooms r ON r.id = st.room_id
            INNER JOIN movies m ON m.id = st.movie_id
            WHERE st.id = :showtime_id
            LIMIT 1
            FOR UPDATE
        ");
        $stStmt->execute([':showtime_id' => $showtimeId]);
        $showtime = $stStmt->fetch();

        if (!$showtime || $showtime['status'] !== 'scheduled' || $showtime['room_status'] !== 'active' || $showtime['movie_status'] === 'ended') {
            $pdo->rollBack();
            return [
                'success'     => false,
                'message'     => 'Suất chiếu hoặc phòng chiếu này hiện không còn mở bán. Mời bạn chọn một suất chiếu khác.',
                'status_code' => 404,
            ];
        }

        if (strtotime((string)$showtime['start_time']) <= time()) {
            $pdo->rollBack();
            return [
                'success'     => false,
                'message'     => 'Suất chiếu vừa đến giờ bắt đầu nên không thể chốt thêm vé mới. Mời bạn chọn một khung giờ chiếu tiếp theo.',
                'status_code' => 400,
            ];
        }

        // Khóa các ghế user đang giữ còn hạn (sắp theo seat_id tăng dần để tránh deadlock)
        $holdsStmt = $pdo->prepare("
            SELECT
                sh.id AS hold_id,
                sh.seat_id,
                sh.expires_at,
                s.seat_code,
                s.seat_type,
                s.is_active
            FROM seat_holds sh
            INNER JOIN seats s ON s.id = sh.seat_id
            WHERE sh.showtime_id = :showtime_id
              AND sh.user_id = :user_id
              AND sh.expires_at > NOW()
            ORDER BY s.id ASC
            FOR UPDATE
        ");
        $holdsStmt->execute([
            ':showtime_id' => $showtimeId,
            ':user_id'     => $userId,
        ]);
        $heldRows = $holdsStmt->fetchAll();

        if (empty($heldRows)) {
            $pdo->rollBack();
            return [
                'success'     => false,
                'message'     => 'Thời gian giữ ghế 5 phút vừa kết thúc trước khi đơn vé được chốt. Hệ thống chưa ghi nhận thanh toán; mời bạn đóng hộp thoại và chọn lại ghế trên sơ đồ.',
                'status_code' => 409,
            ];
        }

        // Đối chiếu danh sách ghế client hiển thị với danh sách thực tế đang giữ
        if (!empty($expectedSeatIds)) {
            $normalizedExpected = array_values(array_unique(array_map('intval', $expectedSeatIds)));
            sort($normalizedExpected);
            $actualHeldIds = array_map(static fn(array $r): int => (int)$r['seat_id'], $heldRows);
            sort($actualHeldIds);

            if ($normalizedExpected !== $actualHeldIds) {
                $pdo->rollBack();
                return [
                    'success'     => false,
                    'message'     => 'Danh sách ghế đang giữ vừa thay đổi (do hết hạn một phần hoặc thao tác từ tab khác) nên đơn vé đã dừng an toàn. Mời bạn đóng hộp thoại và kiểm tra lại ghế trên sơ đồ.',
                    'status_code' => 409,
                ];
            }
        }

        // Kiểm tra ghế đã bán và tính đơn giá phía server
        $checkBookedStmt = $pdo->prepare("
            SELECT id
            FROM booking_seats
            WHERE showtime_id = :showtime_id AND seat_id = :seat_id
            LIMIT 1
            FOR UPDATE
        ");

        $startTime = (string)$showtime['start_time'];
        $basePrice = (float)$showtime['base_price'];

        $seatCodes = [];
        $seatItemsToInsert = [];
        $totalAmount = 0.0;

        foreach ($heldRows as $held) {
            $seatId   = (int)$held['seat_id'];
            $seatCode = (string)$held['seat_code'];
            $seatType = (string)$held['seat_type'];

            if ((int)$held['is_active'] !== 1) {
                $pdo->rollBack();
                return [
                    'success'     => false,
                    'message'     => "Ghế {$seatCode} hiện đang bảo trì, không thể đặt.",
                    'status_code' => 400,
                ];
            }

            $checkBookedStmt->execute([
                ':showtime_id' => $showtimeId,
                ':seat_id'     => $seatId,
            ]);
            if ($checkBookedStmt->fetch()) {
                $pdo->rollBack();
                return [
                    'success'     => false,
                    'message'     => "Ghế {$seatCode} vừa được giao dịch khác hoàn tất trước tích tắc nên đơn này đã dừng an toàn. Mời bạn chọn lại ghế trống khác trên sơ đồ.",
                    'status_code' => 409,
                ];
            }

            $unitPrice = calculatePrice($pdo, $seatType, $startTime, $basePrice);

            $seatCodes[] = $seatCode;
            $totalAmount += $unitPrice;
            $seatItemsToInsert[] = [
                'seat_id'    => $seatId,
                'seat_code'  => $seatCode,
                'seat_type'  => $seatType,
                'unit_price' => $unitPrice,
            ];
        }

        // Tạo đơn đặt vé trong bảng bookings
        $bookingCode = generateUniqueBookingCode($pdo);
        $seatSnapshot = implode(', ', $seatCodes);

        $insertBookingStmt = $pdo->prepare("
            INSERT INTO bookings (
                booking_code, user_id, showtime_id, seat_snapshot,
                total_amount, payment_method, status, booked_at
            ) VALUES (
                :booking_code, :user_id, :showtime_id, :seat_snapshot,
                :total_amount, :payment_method, 'paid', NOW()
            )
        ");
        $insertBookingStmt->execute([
            ':booking_code'   => $bookingCode,
            ':user_id'        => $userId,
            ':showtime_id'    => $showtimeId,
            ':seat_snapshot'  => $seatSnapshot,
            ':total_amount'   => $totalAmount,
            ':payment_method' => $paymentMethod,
        ]);

        $bookingId = (int)$pdo->lastInsertId();

        // Ghi chi tiết ghế đã đặt vào bảng booking_seats
        $insertBookingSeatStmt = $pdo->prepare("
            INSERT INTO booking_seats (booking_id, showtime_id, seat_id, unit_price)
            VALUES (:booking_id, :showtime_id, :seat_id, :unit_price)
        ");

        foreach ($seatItemsToInsert as $item) {
            $insertBookingSeatStmt->execute([
                ':booking_id'  => $bookingId,
                ':showtime_id' => $showtimeId,
                ':seat_id'     => $item['seat_id'],
                ':unit_price' => $item['unit_price'],
            ]);
        }

        // Xóa bản ghi giữ ghế tạm và commit giao dịch
        $deleteHoldsStmt = $pdo->prepare("
            DELETE FROM seat_holds
            WHERE showtime_id = :showtime_id AND user_id = :user_id
        ");
        $deleteHoldsStmt->execute([
            ':showtime_id' => $showtimeId,
            ':user_id'     => $userId,
        ]);

        $pdo->commit();

        return [
            'success'     => true,
            'message'     => "Đặt vé thành công — mã vé điện tử của bạn là {$bookingCode}. Đang chuyển sang trang chi tiết vé...",
            'status_code' => 201,
            'booking'     => [
                'booking_id'     => $bookingId,
                'booking_code'   => $bookingCode,
                'showtime_id'    => $showtimeId,
                'seat_snapshot'  => $seatSnapshot,
                'total_amount'   => $totalAmount,
                'payment_method' => $paymentMethod,
                'seats'          => $seatItemsToInsert,
            ],
        ];
    } catch (PDOException $pdoEx) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }

        // Xử lý trùng ghế ở tầng UNIQUE KEY (SQLSTATE 23000)
        if ((string)$pdoEx->getCode() === '23000') {
            return [
                'success'     => false,
                'message'     => 'Một ghế trong danh sách vừa được giao dịch khác hoàn tất trước tích tắc nên đơn này đã dừng an toàn. Mời bạn chọn lại ghế trống khác trên sơ đồ.',
                'status_code' => 409,
            ];
        }

        throw $pdoEx;
    }
}

// Hủy vé (chỉ cho phép trước giờ chiếu tối thiểu 120 phút) và mở lại ghế trống
function cancelBookingWithTransaction(PDO $pdo, int $bookingId, int $userId): array
{
    try {
        $pdo->beginTransaction();

        // Khóa đơn vé và tính số phút còn lại trước giờ chiếu
        $stmt = $pdo->prepare("
            SELECT
                b.id,
                b.booking_code,
                b.user_id,
                b.showtime_id,
                b.seat_snapshot,
                b.status,
                st.start_time,
                TIMESTAMPDIFF(MINUTE, NOW(), st.start_time) AS minutes_until_start
            FROM bookings b
            INNER JOIN showtimes st ON st.id = b.showtime_id
            WHERE b.id = :booking_id
            LIMIT 1
            FOR UPDATE
        ");
        $stmt->execute([':booking_id' => $bookingId]);
        $booking = $stmt->fetch();

        if (!$booking) {
            $pdo->rollBack();
            return [
                'success'     => false,
                'message'     => 'Không tìm thấy đơn đặt vé yêu cầu.',
                'status_code' => 404,
            ];
        }

        // Kiểm tra quyền sở hữu, trạng thái và thời hạn hủy vé
        if ((int)$booking['user_id'] !== $userId) {
            $pdo->rollBack();
            return [
                'success'     => false,
                'message'     => 'Bạn không có quyền hủy vé của người dùng khác.',
                'status_code' => 403,
            ];
        }

        if ($booking['status'] === 'cancelled') {
            $pdo->rollBack();
            return [
                'success'     => false,
                'message'     => 'Vé này đã được hủy trước đó rồi.',
                'status_code' => 400,
            ];
        }

        $minutesUntilStart = (int)$booking['minutes_until_start'];
        if ($minutesUntilStart < MIN_MINUTES_BEFORE_SHOWTIME_TO_CANCEL) {
            $pdo->rollBack();
            return [
                'success'     => false,
                'message'     => 'Suất chiếu còn dưới 2 giờ nữa sẽ bắt đầu (hoặc đã diễn ra) nên hệ thống ngừng nhận hủy trực tuyến cho vé này. Bạn hãy kiểm tra lại giờ chiếu trên thẻ vé điện tử.',
                'status_code' => 422,
            ];
        }

        // Đánh dấu hủy đơn và xóa ghế khỏi booking_seats để mở bán lại
        $updateStmt = $pdo->prepare("
            UPDATE bookings
            SET status = 'cancelled',
                cancelled_at = NOW()
            WHERE id = :booking_id
        ");
        $updateStmt->execute([':booking_id' => $bookingId]);

        $releaseSeatsStmt = $pdo->prepare("
            DELETE FROM booking_seats
            WHERE booking_id = :booking_id
        ");
        $releaseSeatsStmt->execute([':booking_id' => $bookingId]);

        $pdo->commit();

        $code = (string)$booking['booking_code'];
        $seats = (string)$booking['seat_snapshot'];

        return [
            'success'     => true,
            'message'     => "Đã hủy mã vé {$code} thành công và mở trống lại ghế ({$seats}) trên sơ đồ. Bạn có thể đặt lại suất khác bất cứ lúc nào.",
            'status_code' => 200,
        ];
    } catch (PDOException $pdoEx) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $pdoEx;
    }
}
