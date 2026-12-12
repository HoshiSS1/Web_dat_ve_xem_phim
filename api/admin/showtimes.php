<?php
// api/admin/showtimes.php

declare(strict_types=1);

require_once __DIR__ . '/../../includes/auth.php';

// Kiểm tra quyền Admin ở phía Server
requireAdmin();

$action = $_GET['action'] ?? 'list';

try {
    switch ($action) {
        case 'list':
            handleAdminListShowtimes();
            break;

        case 'save':
            handleAdminSaveShowtime();
            break;

        case 'delete':
            handleAdminDeleteShowtime();
            break;

        case 'reseed_dates':
            require __DIR__ . '/../../database/reseed_dates.php';
            break;

        default:
            sendJson(false, 'Yêu cầu thao tác không hợp lệ. Vui lòng tải lại trang và thử lại.', [], 400);
    }
} catch (PDOException $pdoEx) {
    if (getDB()->inTransaction()) {
        getDB()->rollBack();
    }
    error_log('[CineGo Admin Showtimes PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi cơ sở dữ liệu khi quản lý suất chiếu.', [], 500);
} catch (Throwable $ex) {
    error_log('[CineGo Admin Showtimes] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi hệ thống khi quản lý suất chiếu.', [], 500);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 1: Lấy danh sách suất chiếu (Có thể lọc theo ngày hoặc theo phim)
 * Endpoint: GET /api/admin/showtimes.php?action=list
 * ----------------------------------------------------------------------------
 */
function handleAdminListShowtimes(): void
{
    requireMethod('GET');
    $pdo = getDB();

    $stmt = $pdo->query("
        SELECT
            st.id,
            st.movie_id,
            st.room_id,
            st.start_time,
            st.end_time,
            st.base_price,
            st.status,
            m.title AS movie_title,
            m.duration_minutes,
            r.name AS room_name,
            r.screen_type,
            (SELECT COUNT(*) FROM booking_seats bs WHERE bs.showtime_id = st.id) AS sold_seats
        FROM showtimes st
        INNER JOIN movies m ON m.id = st.movie_id
        INNER JOIN rooms r ON r.id = st.room_id
        ORDER BY
            (st.start_time >= NOW()) DESC,
            CASE WHEN st.start_time >= NOW() THEN st.start_time END ASC,
            st.start_time DESC
        LIMIT 500
    ");
    $rows = $stmt->fetchAll();

    foreach ($rows as &$row) {
        $row['id']               = (int)$row['id'];
        $row['movie_id']         = (int)$row['movie_id'];
        $row['room_id']          = (int)$row['room_id'];
        $row['duration_minutes'] = (int)$row['duration_minutes'];
        $row['base_price']       = (float)$row['base_price'];
        $row['sold_seats']       = (int)$row['sold_seats'];
        $row['time_slot']        = getTimeSlotFromDateTime((string)$row['start_time']);
        $row['time_slot_label']  = getTimeSlotLabel($row['time_slot']);
    }
    unset($row);

    sendJson(true, 'Tải danh sách suất chiếu thành công.', [
        'showtimes' => $rows
    ]);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 2: Thêm mới hoặc Cập nhật suất chiếu (Có CHẶN TRÙNG GIỜ PHÒNG CHIẾU)
 * Endpoint: POST /api/admin/showtimes.php?action=save
 * ----------------------------------------------------------------------------
 */
function handleAdminSaveShowtime(): void
{
    requireMethod('POST');

    $input = getJsonInput();
    verifyCsrfToken($input);

    $id        = (int)($input['id'] ?? 0);
    $movieId   = (int)($input['movie_id'] ?? 0);
    $roomId    = (int)($input['room_id'] ?? 0);
    $startTime = cleanInput($input['start_time'] ?? '');
    $basePrice = (float)($input['base_price'] ?? 65000);
    $status    = cleanInput($input['status'] ?? 'scheduled');

    if ($movieId <= 0 || $roomId <= 0) {
        sendJson(false, 'Vui lòng chọn Phim và Phòng chiếu hợp lệ.', [], 422);
    }

    $startTs = strtotime($startTime);
    if ($startTs === false) {
        sendJson(false, 'Thời gian bắt đầu suất chiếu không hợp lệ.', [], 422);
    }

    if (!in_array($status, ['scheduled', 'cancelled'], true)) {
        sendJson(false, 'Trạng thái suất chiếu không hợp lệ.', [], 422);
    }

    if ($basePrice < 10000 || $basePrice > 2000000) {
        sendJson(false, 'Giá vé cơ sở phải nằm trong khoảng từ 10.000 đ đến 2.000.000 đ.', [], 422);
    }

    $pdo = getDB();
    $pdo->beginTransaction();

    // Khóa dòng phòng chiếu để ngăn 2 Admin cùng xếp lịch trùng giờ vào 1 phòng tại cùng thời điểm
    $roomLockStmt = $pdo->prepare('SELECT id, status FROM rooms WHERE id = :room_id LIMIT 1 FOR UPDATE');
    $roomLockStmt->execute([':room_id' => $roomId]);
    $roomRow = $roomLockStmt->fetch();
    if (!$roomRow) {
        $pdo->rollBack();
        sendJson(false, 'Phòng chiếu được chọn không tồn tại.', [], 404);
    }
    if ($roomRow['status'] !== 'active' && $status === 'scheduled') {
        $pdo->rollBack();
        sendJson(false, 'Phòng chiếu này đang ở trạng thái bảo trì, không thể mở bán suất chiếu.', [], 422);
    }

    // Nếu sửa suất chiếu hiện có, chặn đổi Phim / Phòng / Giờ bắt đầu khi suất đã có vé hợp lệ hoặc ghế đang giữ
    if ($id > 0) {
        $curStStmt = $pdo->prepare('SELECT movie_id, room_id, start_time FROM showtimes WHERE id = :id LIMIT 1 FOR UPDATE');
        $curStStmt->execute([':id' => $id]);
        $curSt = $curStStmt->fetch();
        if (!$curSt) {
            $pdo->rollBack();
            sendJson(false, 'Không tìm thấy suất chiếu cần cập nhật.', [], 404);
        }

        $coreScheduleChanged = (
            (int)$curSt['movie_id'] !== $movieId ||
            (int)$curSt['room_id'] !== $roomId ||
            strtotime((string)$curSt['start_time']) !== $startTs
        );

        if ($coreScheduleChanged) {
            $activeUseStmt = $pdo->prepare("
                SELECT
                    (SELECT COUNT(*) FROM bookings WHERE showtime_id = :st1 AND status = 'paid')
                  + (SELECT COUNT(*) FROM seat_holds WHERE showtime_id = :st2 AND expires_at > NOW())
            ");
            $activeUseStmt->execute([':st1' => $id, ':st2' => $id]);
            if ((int)$activeUseStmt->fetchColumn() > 0) {
                $pdo->rollBack();
                sendJson(
                    false,
                    'Không thể đổi Phim, Phòng chiếu hoặc Giờ bắt đầu của suất chiếu đã có vé bán hợp lệ (hoặc khách đang giữ ghế)! Để bảo toàn thông tin trên vé khách đã mua, bạn chỉ có thể giữ nguyên lịch hoặc chuyển trạng thái suất chiếu.',
                    [],
                    409
                );
            }
        }
    }

    // Bước 1: Lấy thời lượng phim (duration_minutes) để tự động tính giờ kết thúc (end_time)
    // Cộng thêm 15 phút dọn vệ sinh phòng chiếu giữa 2 suất liên tiếp
    $movieStmt = $pdo->prepare('SELECT title, duration_minutes, status FROM movies WHERE id = :id LIMIT 1');
    $movieStmt->execute([':id' => $movieId]);
    $movie = $movieStmt->fetch();

    if (!$movie) {
        $pdo->rollBack();
        sendJson(false, 'Bộ phim được chọn không tồn tại.', [], 404);
    }
    if ($movie['status'] === 'ended' && $status === 'scheduled') {
        $pdo->rollBack();
        sendJson(false, 'Không thể mở bán suất chiếu cho bộ phim đang ở trạng thái ngừng chiếu.', [], 422);
    }

    $durationMinutes = (int)$movie['duration_minutes'];
    $cleaningBufferMinutes = 15;
    $endTs = $startTs + (($durationMinutes + $cleaningBufferMinutes) * 60);

    $formattedStart = date('Y-m-d H:i:s', $startTs);
    $formattedEnd   = date('Y-m-d H:i:s', $endTs);

    // ========================================================================
    // GIẢI THÍCH THUẬT TOÁN CHẶN TRÙNG GIỜ TRONG CÙNG MỘT PHÒNG CHIẾU:
    // ========================================================================
    // Bước 2: Hai khoảng thời gian [Start_Mới, End_Mới] và [Start_Cũ, End_Cũ]
    //         trong cùng một phòng (room_id) sẽ giao nhau (trùng lịch) khi và chỉ khi:
    //         (Start_Mới < End_Cũ) VÀ (End_Mới > Start_Cũ)
    // Tại sao làm vậy: Công thức toán học này bao quát cả 4 trường hợp trùng:
    //   1. Suất mới bắt đầu giữa chừng suất cũ.
    //   2. Suất mới kết thúc giữa chừng suất cũ.
    //   3. Suất mới nằm gọn bên trong suất cũ.
    //   4. Suất mới bao trùm toàn bộ suất cũ.
    if ($status === 'scheduled') {
        $overlapSql = "
            SELECT
                st.id,
                st.start_time,
                st.end_time,
                m.title AS conflict_movie_title
            FROM showtimes st
            INNER JOIN movies m ON m.id = st.movie_id
            WHERE st.room_id = :room_id
              AND st.status = 'scheduled'
              AND st.id != :exclude_id
              AND st.start_time < :new_end_time
              AND st.end_time > :new_start_time
            LIMIT 1
        ";
        $overlapStmt = $pdo->prepare($overlapSql);
        $overlapStmt->execute([
            ':room_id'        => $roomId,
            ':exclude_id'     => $id,
            ':new_end_time'   => $formattedEnd,
            ':new_start_time' => $formattedStart,
        ]);
        $conflict = $overlapStmt->fetch();

        if ($conflict) {
            $pdo->rollBack();
            $cTitle = (string)$conflict['conflict_movie_title'];
            $cStart = date('H:i d/m/Y', strtotime((string)$conflict['start_time']));
            $cEnd   = date('H:i d/m/Y', strtotime((string)$conflict['end_time']));

            sendJson(
                false,
                "Không thể xếp lịch! Phòng chiếu này đã bị trùng giờ với phim \"{$cTitle}\" (từ {$cStart} đến {$cEnd}, đã tính 15 phút dọn phòng).",
                ['conflict' => $conflict],
                409
            );
        }
    }

    // Bước 3: Lưu suất chiếu vào CSDL
    if ($id > 0) {
        $stmt = $pdo->prepare("
            UPDATE showtimes
            SET movie_id   = :movie_id,
                room_id    = :room_id,
                start_time = :start_time,
                end_time   = :end_time,
                base_price = :base_price,
                status     = :status
            WHERE id = :id
        ");
        $stmt->execute([
            ':movie_id'   => $movieId,
            ':room_id'    => $roomId,
            ':start_time' => $formattedStart,
            ':end_time'   => $formattedEnd,
            ':base_price' => $basePrice,
            ':status'     => $status,
            ':id'         => $id,
        ]);

        $pdo->commit();
        sendJson(true, 'Đã cập nhật suất chiếu thành công!');
    }

    $stmt = $pdo->prepare("
        INSERT INTO showtimes (movie_id, room_id, start_time, end_time, base_price, status)
        VALUES (:movie_id, :room_id, :start_time, :end_time, :base_price, :status)
    ");
    $stmt->execute([
        ':movie_id'   => $movieId,
        ':room_id'    => $roomId,
        ':start_time' => $formattedStart,
        ':end_time'   => $formattedEnd,
        ':base_price' => $basePrice,
        ':status'     => $status,
    ]);

    $newShowtimeId = (int)$pdo->lastInsertId();
    $pdo->commit();

    sendJson(true, 'Đã tạo suất chiếu mới thành công (Không bị trùng lịch phòng)!', [
        'showtime_id' => $newShowtimeId
    ], 201);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 3: Xóa hoặc Hủy suất chiếu
 * Endpoint: POST /api/admin/showtimes.php?action=delete
 * ----------------------------------------------------------------------------
 */
function handleAdminDeleteShowtime(): void
{
    requireMethod('POST');

    $input = getJsonInput();
    verifyCsrfToken($input);

    $id = (int)($input['id'] ?? 0);
    if ($id <= 0) {
        sendJson(false, 'Mã suất chiếu không hợp lệ.', [], 400);
    }

    $pdo = getDB();

    // Kiểm tra xem suất chiếu này đã có vé bán chưa
    $checkStmt = $pdo->prepare('SELECT COUNT(*) FROM bookings WHERE showtime_id = :id');
    $checkStmt->execute([':id' => $id]);

    if ((int)$checkStmt->fetchColumn() > 0) {
        $pdo->prepare("UPDATE showtimes SET status = 'cancelled' WHERE id = :id")->execute([':id' => $id]);
        sendJson(true, 'Suất chiếu này đã có đơn đặt vé nên được chuyển sang trạng thái "Đã hủy".');
    }

    $pdo->prepare('DELETE FROM showtimes WHERE id = :id')->execute([':id' => $id]);
    sendJson(true, 'Đã xóa suất chiếu thành công.');
}

