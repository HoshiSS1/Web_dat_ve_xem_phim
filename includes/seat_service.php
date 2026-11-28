<?php
/**
 * ============================================================================
 * TÊN FILE: includes/seat_service.php
 * MỤC ĐÍCH: Chứa toàn bộ nghiệp vụ cốt lõi về XỬ LÝ GHẾ & ĐẶT VÉ của CineGo:
 *           1. Dọn dẹp các bản ghi giữ ghế đã quá hạn 5 phút.
 *           2. Hàm calculatePrice() tính giá vé theo Loại ghế + Khung giờ.
 *           3. Lấy sơ đồ ghế 3 trạng thái (Trống / Đang giữ / Đã đặt).
 *           4. Giữ ghế tạm 5 phút (holdSeatWithTransaction) và Nhả ghế.
 *           5. Xác nhận đặt vé (confirmBookingWithTransaction) trong MỘT
 *              Transaction duy nhất (kiểm tra giữ ghế, chống mua trùng,
 *              tạo mã vé duy nhất, ghi vé, xóa bản ghi giữ ghế).
 *           6. Hủy vé (cancelBookingWithTransaction) khi còn cách giờ chiếu
 *              ít nhất 2 tiếng và hoàn trả ghế về trạng thái trống.
 * AI GỌI FILE NÀY: api/seats.php, api/bookings.php, api/concurrency_test.php,
 *                  includes/cleanup_holds.php.
 * ĐẦU VÀO: Đối tượng PDO và các tham số showtime_id, seat_id, user_id, booking_id.
 * ĐẦU RA: Mảng kết quả nghiệp vụ để API trả về JSON cho Client.
 * ============================================================================
 */

declare(strict_types=1);

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/helpers.php';

// Thời gian giữ ghế tạm thời tính bằng giây (5 phút = 300 giây)
define('SEAT_HOLD_DURATION_SECONDS', 300);

// Số ghế tối đa 1 thành viên được giữ cùng lúc trong 1 suất chiếu
define('MAX_HOLD_SEATS_PER_USER', 8);

// Số phút tối thiểu trước giờ chiếu để được phép hủy vé (2 tiếng = 120 phút)
define('MIN_MINUTES_BEFORE_SHOWTIME_TO_CANCEL', 120);

/**
 * Dọn dẹp (Xóa) tất cả các bản ghi giữ ghế tạm thời đã hết hạn (expires_at <= NOW()).
 *
 * @param PDO $pdo Đối tượng kết nối PDO
 * @return int Số lượng bản ghi giữ ghế quá hạn đã được xóa
 */
function cleanupExpiredSeatHolds(PDO $pdo): int
{
    $stmt = $pdo->prepare('DELETE FROM seat_holds WHERE expires_at <= NOW()');
    $stmt->execute();

    return $stmt->rowCount();
}

/**
 * Tính đơn giá của 1 chiếc ghế cụ thể dựa theo Loại ghế (seat_type) và Thời gian
 * bắt đầu suất chiếu (start_time).
 *
 * @param PDO    $pdo       Đối tượng kết nối PDO
 * @param string $seatType  Loại ghế: 'standard' | 'vip' | 'couple'
 * @param string $startTime Thời điểm bắt đầu suất chiếu (DATETIME)
 * @param float  $basePrice Giá cơ sở dự phòng (nếu không tìm thấy trong bảng price_rules)
 * @return float Đơn giá vé (VNĐ)
 */
function calculatePrice(PDO $pdo, string $seatType, string $startTime, float $basePrice = 65000.0): float
{
    // Bước 1: Xác định khung giờ chiếu ('morning', 'afternoon', 'evening', 'weekend')
    // Tại sao làm vậy: Rạp áp dụng biểu giá động theo khung giờ và ngày cuối tuần.
    $timeSlot = getTimeSlotFromDateTime($startTime);

    // Bước 2: Truy vấn đơn giá trong bảng price_rules ứng với cặp (seat_type, time_slot)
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

    // Bước 3: Giá dự phòng nếu bảng price_rules chưa có dòng cấu hình tương ứng
    return match ($seatType) {
        'vip'    => $basePrice + 15000.0,
        'couple' => $basePrice * 2.0,
        default  => $basePrice,
    };
}

/**
 * Tính bảng giá cả 3 loại ghế (standard, vip, couple) cho một thời điểm chiếu cụ thể.
 *
 * @param PDO    $pdo       Đối tượng kết nối PDO
 * @param string $startTime Thời gian bắt đầu suất chiếu (DATETIME)
 * @param float  $basePrice Giá cơ sở dự phòng của suất chiếu
 * @return array{time_slot: string, time_slot_label: string, prices: array<string, float>}
 */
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

/**
 * Lấy toàn bộ thông tin suất chiếu và sơ đồ ghế kèm trạng thái từng ghế.
 *
 * @param PDO      $pdo           Đối tượng kết nối PDO
 * @param int      $showtimeId    Mã suất chiếu
 * @param int|null $currentUserId Mã người dùng đang xem (null nếu là Khách)
 * @return array
 */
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
        sendJson(false, 'Không tìm thấy thông tin suất chiếu này. Mời bạn quay về Trang chủ để xem lịch chiếu mới nhất.', [], 404);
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

/**
 * Giữ ghế tạm 5 phút bằng TRANSACTION + SELECT ... FOR UPDATE.
 *
 * @param PDO $pdo        Đối tượng kết nối PDO
 * @param int $showtimeId Mã suất chiếu
 * @param int $seatId     Mã ghế cần giữ
 * @param int $userId     Mã thành viên đang thao tác
 * @return array{success: bool, message: string, status_code: int}
 */
function holdSeatWithTransaction(PDO $pdo, int $showtimeId, int $seatId, int $userId): array
{
    try {
        // Bước 1: Mở Transaction trên InnoDB
        $pdo->beginTransaction();

        // Bước 2: Khóa dòng ghế, suất chiếu, phòng chiếu và trạng thái phim bằng SELECT ... FOR UPDATE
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

        // Bước 3: Kiểm tra ghế đã bị đặt trong booking_seats chưa (FOR UPDATE)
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

        // Bước 4: Xóa bản ghi giữ ghế đã hết hạn của ghế này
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

        // Bước 5: Kiểm tra xem ghế đang bị ai giữ còn hạn không (FOR UPDATE)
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

        // Bước 6: Kiểm tra giới hạn tối đa 8 ghế giữ cùng lúc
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

        // Bước 7: INSERT bản ghi giữ ghế 5 phút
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

        // Bước 8: Đồng bộ thời gian hết hạn 5 phút cho tất cả ghế đang giữ của user này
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

        // Bước 9: Commit Transaction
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

/**
 * Nhả (Bỏ chọn) 1 ghế đang được giữ bởi chính người dùng hiện tại.
 */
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

/**
 * Nhả toàn bộ các ghế đang giữ của người dùng hiện tại trong một suất chiếu.
 */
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

/**
 * Sinh mã vé điện tử duy nhất (Ví dụ: CG-261101-A8F2) và kiểm tra không trùng trong bảng bookings.
 *
 * @param PDO $pdo Đối tượng kết nối PDO
 * @return string Mã vé duy nhất (tối đa 20 ký tự)
 */
function generateUniqueBookingCode(PDO $pdo): string
{
    $datePart = date('Ymd'); // Đúng định dạng CG-YYYYMMDD-XXXXXX (18 ký tự trong VARCHAR(20))
    $checkStmt = $pdo->prepare('SELECT id FROM bookings WHERE booking_code = :code LIMIT 1');

    // Lặp cho đến khi sinh được mã chưa từng tồn tại trong bảng bookings
    do {
        $randomHex = strtoupper(bin2hex(random_bytes(3))); // 6 ký tự HEX ngẫu nhiên (VD: 8F4A2C)
        $code = "CG-{$datePart}-{$randomHex}";
        $checkStmt->execute([':code' => $code]);
    } while ($checkStmt->fetch());

    return $code;
}

/**
 * ============================================================================
 * HÀM QUAN TRỌNG NHẤT GIAI ĐOẠN 5: XÁC NHẬN ĐẶT VÉ TRONG MỘT TRANSACTION
 * (confirmBookingWithTransaction)
 * Thực hiện toàn bộ quy trình kiểm tra giữ ghế -> khóa dòng chống trùng ->
 * tính giá vé Server-side -> tạo đơn bookings -> ghi chi tiết booking_seats ->
 * xóa bản ghi seat_holds trong MỘT giao dịch nguyên tử (Atomic Transaction).
 * ============================================================================
 *
 * @param PDO    $pdo           Đối tượng kết nối PDO
 * @param int    $showtimeId    Mã suất chiếu
 * @param int    $userId        Mã thành viên đang đặt vé
 * @param string $paymentMethod Phương thức thanh toán mô phỏng ('SIMULATED_QR' | 'SIMULATED_MOMO' | 'SIMULATED_ATM')
 * @return array{success: bool, message: string, status_code: int, booking?: array}
 */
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
        // Bước 1: Mở Transaction trên InnoDB.
        // Tại sao làm vậy: Đảm bảo tất cả các thao tác đọc khóa dòng, ghi bảng bookings,
        // ghi bảng booking_seats và xóa bảng seat_holds hoặc thành công cả, hoặc không làm gì cả!
        $pdo->beginTransaction();

        // Bước 2: Khóa và kiểm tra thông tin suất chiếu + phòng chiếu + phim bằng "SELECT ... FOR UPDATE"
        // Tại sao làm vậy: Đảm bảo suất chiếu không bị Admin hủy, phòng không chuyển bảo trì ngay lúc khách đang bấm thanh toán.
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

        // Bước 3: Lấy và KHÓA (FOR UPDATE) tất cả các ghế mà CHÍNH NGƯỜI DÙNG NÀY đang giữ còn hạn (expires_at > NOW())
        // Tại sao làm vậy:
        //   - Đảm bảo người dùng phải đang giữ ghế hợp lệ và chưa bị quá hạn 5 phút.
        //   - Sắp xếp ORDER BY s.id ASC để luôn khóa các dòng ghế theo thứ tự tăng dần ID,
        //     giúp phòng tránh hiện tượng Deadlock (Khóa chết) khi nhiều giao dịch chạy song song!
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

        // Bước 3b: Đối chiếu danh sách ghế người dùng nhìn thấy trên hộp thoại xác nhận với danh sách thực tế còn hạn trong DB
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

        // Bước 4: Kiểm tra lại trong bảng booking_seats (Kèm FOR UPDATE) xem có ghế nào đã bị mua chưa
        // Tại sao làm vậy: Lớp phòng thủ kép kiểm tra chắc chắn không có ghế nào trong danh sách
        // đã xuất hiện trong bảng ghế đã bán trước khi tiến hành INSERT.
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

            // Bước 5: Tính đơn giá từng ghế ngay tại Server bằng hàm calculatePrice()
            // Tại sao làm vậy: Tuyệt đối không nhận giá tiền từ Client gửi lên để tránh bị sửa giá bằng F12!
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

        // Bước 6: Sinh mã vé điện tử duy nhất và tạo hóa đơn tổng trong bảng bookings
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

        // Bước 7: Ghi từng ghế vào bảng booking_seats (Có ràng buộc UNIQUE(showtime_id, seat_id) bảo vệ)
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

        // Bước 8: Xóa toàn bộ bản ghi giữ ghế tạm thời của người dùng này trong suất chiếu đó
        // Tại sao làm vậy: Vì ghế đã chính thức chuyển sang bảng booking_seats (đã bán),
        // nên không cần nằm trong bảng giữ tạm seat_holds nữa.
        $deleteHoldsStmt = $pdo->prepare("
            DELETE FROM seat_holds
            WHERE showtime_id = :showtime_id AND user_id = :user_id
        ");
        $deleteHoldsStmt->execute([
            ':showtime_id' => $showtimeId,
            ':user_id'     => $userId,
        ]);

        // Bước 9: Xác nhận hoàn tất toàn bộ giao dịch đặt vé (Commit)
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

        // Bước 10: Nếu 2 giao dịch đụng độ tại chốt chặn cuối cùng UNIQUE KEY uq_booked_showtime_seat (SQLSTATE 23000)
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

/**
 * ============================================================================
 * HÀM HỦY VÉ (cancelBookingWithTransaction)
 * Quy định: Chỉ cho phép hủy khi vé đang ở trạng thái 'paid' và thời điểm hiện tại
 *           còn cách giờ chiếu (start_time) ÍT NHẤT 2 TIẾNG (120 phút).
 *           Khi hủy vé, các ghế được xóa khỏi bảng booking_seats để trả về TRỐNG.
 * ============================================================================
 *
 * @param PDO $pdo       Đối tượng kết nối PDO
 * @param int $bookingId Mã đơn vé cần hủy
 * @param int $userId    Mã thành viên yêu cầu hủy
 * @return array{success: bool, message: string, status_code: int}
 */
function cancelBookingWithTransaction(PDO $pdo, int $bookingId, int $userId): array
{
    try {
        // Bước 1: Mở Transaction
        $pdo->beginTransaction();

        // Bước 2: Khóa dòng đơn vé cần hủy và lấy giờ bắt đầu suất chiếu kèm số phút còn lại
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

        // Bước 3: Kiểm tra quyền sở hữu vé (Chống người dùng A hủy vé của người dùng B)
        if ((int)$booking['user_id'] !== $userId) {
            $pdo->rollBack();
            return [
                'success'     => false,
                'message'     => 'Bạn không có quyền hủy vé của người dùng khác.',
                'status_code' => 403,
            ];
        }

        // Bước 4: Kiểm tra trạng thái vé
        if ($booking['status'] === 'cancelled') {
            $pdo->rollBack();
            return [
                'success'     => false,
                'message'     => 'Vé này đã được hủy trước đó rồi.',
                'status_code' => 400,
            ];
        }

        // Bước 5: Kiểm tra quy định thời gian: Phải còn cách giờ chiếu ít nhất 2 tiếng (120 phút)
        $minutesUntilStart = (int)$booking['minutes_until_start'];
        if ($minutesUntilStart < MIN_MINUTES_BEFORE_SHOWTIME_TO_CANCEL) {
            $pdo->rollBack();
            return [
                'success'     => false,
                'message'     => 'Suất chiếu còn dưới 2 giờ nữa sẽ bắt đầu (hoặc đã diễn ra) nên hệ thống ngừng nhận hủy trực tuyến cho vé này. Bạn hãy kiểm tra lại giờ chiếu trên thẻ vé điện tử.',
                'status_code' => 422,
            ];
        }

        // Bước 6: Cập nhật trạng thái đơn vé sang 'cancelled' và ghi nhận thời điểm hủy
        $updateStmt = $pdo->prepare("
            UPDATE bookings
            SET status = 'cancelled',
                cancelled_at = NOW()
            WHERE id = :booking_id
        ");
        $updateStmt->execute([':booking_id' => $bookingId]);

        // Bước 7: Xóa các dòng ghế của đơn vé này trong bảng booking_seats
        // Tại sao làm vậy: Giải phóng ràng buộc UNIQUE(showtime_id, seat_id) để các ghế đó
        // lập tức trở về trạng thái TRỐNG trên sơ đồ phòng chiếu cho khách hàng khác đặt mua.
        // Lịch sử các mã ghế cũ vẫn được bảo toàn trong cột bookings.seat_snapshot!
        $releaseSeatsStmt = $pdo->prepare("
            DELETE FROM booking_seats
            WHERE booking_id = :booking_id
        ");
        $releaseSeatsStmt->execute([':booking_id' => $bookingId]);

        // Bước 8: Commit Transaction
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
