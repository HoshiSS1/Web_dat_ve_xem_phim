<?php
/**
 * ============================================================================
 * TÊN FILE: api/admin/rooms.php
 * MỤC ĐÍCH: API Quản trị Phòng chiếu tại rạp CineGo Đà Nẵng:
 *           - Lấy danh sách phòng chiếu kèm thống kê số ghế Thường / VIP / Đôi.
 *           - Thêm mới phòng chiếu & TỰ ĐỘNG SINH sơ đồ ghế (seats) trong
 *             một Transaction.
 *           - Cập nhật thông tin phòng chiếu hoặc trạng thái bảo trì.
 *           - Xóa phòng chiếu (nếu chưa có lịch chiếu gắn kèm).
 * AI GỌI FILE NÀY: Giao diện quản trị admin/index.html (admin/admin.js).
 * ĐẦU VÀO: GET ?action=list | POST ?action=save | POST ?action=delete.
 * ĐẦU RA: JSON chuẩn.
 * ============================================================================
 */

declare(strict_types=1);

require_once __DIR__ . '/../../includes/auth.php';

// Kiểm tra quyền Admin ở phía Server
requireAdmin();

$action = $_GET['action'] ?? 'list';

try {
    switch ($action) {
        case 'list':
            handleAdminListRooms();
            break;

        case 'save':
            handleAdminSaveRoom();
            break;

        case 'delete':
            handleAdminDeleteRoom();
            break;

        default:
            sendJson(false, 'Hành động (action) không hợp lệ trong api/admin/rooms.php.', [], 400);
    }
} catch (PDOException $pdoEx) {
    if (getDB()->inTransaction()) {
        getDB()->rollBack();
    }
    error_log('[CineGo Admin Rooms PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi cơ sở dữ liệu khi quản lý phòng chiếu.', [], 500);
} catch (Throwable $ex) {
    error_log('[CineGo Admin Rooms] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi hệ thống khi xử lý phòng chiếu.', [], 500);
}

/**
 * Tự động tạo lại sơ đồ ghế vật lý cho phòng chiếu dựa theo số hàng (totalRows) và số cột (totalCols).
 * Quy tắc phân hạng ghế tự động:
 *   - 2 hàng đầu (A, B)    : 'standard' (Ghế Thường)
 *   - Hàng cuối cùng       : 'couple'   (Ghế Đôi)
 *   - Các hàng ở giữa      : 'vip'      (Ghế VIP)
 *
 * @param PDO $pdo       Đối tượng kết nối PDO
 * @param int $roomId    Mã phòng chiếu
 * @param int $totalRows Tổng số hàng ghế (3..12)
 * @param int $totalCols Tổng số ghế mỗi hàng (4..16)
 * @return void
 */
function generateRoomSeats(PDO $pdo, int $roomId, int $totalRows, int $totalCols): void
{
    $insertStmt = $pdo->prepare("
        INSERT INTO seats (room_id, seat_row, seat_col, seat_code, seat_type, is_active)
        VALUES (:room_id, :seat_row, :seat_col, :seat_code, :seat_type, 1)
    ");

    for ($r = 0; $r < $totalRows; $r++) {
        $rowLetter = chr(ord('A') + $r); // A, B, C, D...

        if ($r <= 1) {
            $seatType = 'standard';
        } elseif ($r === $totalRows - 1) {
            $seatType = 'couple';
        } else {
            $seatType = 'vip';
        }

        for ($c = 1; $c <= $totalCols; $c++) {
            $seatCode = $rowLetter . $c;
            $insertStmt->execute([
                ':room_id'   => $roomId,
                ':seat_row'  => $rowLetter,
                ':seat_col'  => $c,
                ':seat_code' => $seatCode,
                ':seat_type' => $seatType,
            ]);
        }
    }
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 1: Lấy danh sách các phòng chiếu kèm số lượng ghế thực tế
 * Endpoint: GET /api/admin/rooms.php?action=list
 * ----------------------------------------------------------------------------
 */
function handleAdminListRooms(): void
{
    requireMethod('GET');
    $pdo = getDB();

    $stmt = $pdo->query("
        SELECT
            r.*,
            COUNT(s.id) AS total_seats,
            SUM(CASE WHEN s.seat_type = 'standard' THEN 1 ELSE 0 END) AS standard_seats,
            SUM(CASE WHEN s.seat_type = 'vip' THEN 1 ELSE 0 END) AS vip_seats,
            SUM(CASE WHEN s.seat_type = 'couple' THEN 1 ELSE 0 END) AS couple_seats
        FROM rooms r
        LEFT JOIN seats s ON s.room_id = r.id
        GROUP BY r.id
        ORDER BY r.id ASC
    ");
    $rooms = $stmt->fetchAll();

    foreach ($rooms as &$room) {
        $room['id']             = (int)$room['id'];
        $room['total_rows']     = (int)$room['total_rows'];
        $room['total_cols']     = (int)$room['total_cols'];
        $room['total_seats']    = (int)$room['total_seats'];
        $room['standard_seats'] = (int)$room['standard_seats'];
        $room['vip_seats']      = (int)$room['vip_seats'];
        $room['couple_seats']   = (int)$room['couple_seats'];
    }
    unset($room);

    sendJson(true, 'Tải danh sách phòng chiếu thành công.', [
        'rooms' => $rooms
    ]);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 2: Thêm mới hoặc Cập nhật phòng chiếu
 * Endpoint: POST /api/admin/rooms.php?action=save
 * ----------------------------------------------------------------------------
 */
function handleAdminSaveRoom(): void
{
    requireMethod('POST');

    $input = getJsonInput();
    verifyCsrfToken($input);

    $id         = (int)($input['id'] ?? 0);
    $name       = cleanInput($input['name'] ?? '');
    $totalRows  = (int)($input['total_rows'] ?? 6);
    $totalCols  = (int)($input['total_cols'] ?? 8);
    $screenType = cleanInput($input['screen_type'] ?? '2D Standard');
    $status     = cleanInput($input['status'] ?? 'active');

    if (mb_strlen($name) < 2 || mb_strlen($name) > 50) {
        sendJson(false, 'Tên phòng chiếu phải từ 2 đến 50 ký tự.', [], 422);
    }
    if ($totalRows < 3 || $totalRows > 12) {
        sendJson(false, 'Số hàng ghế phải từ 3 đến 12 hàng (A..L).', [], 422);
    }
    if ($totalCols < 4 || $totalCols > 16) {
        sendJson(false, 'Số ghế mỗi hàng phải từ 4 đến 16 cột.', [], 422);
    }
    if (!in_array($status, ['active', 'maintenance'], true)) {
        sendJson(false, 'Trạng thái phòng chiếu không hợp lệ.', [], 422);
    }

    $pdo = getDB();
    $pdo->beginTransaction();

    if ($id > 0) {
        // Kiểm tra thông tin phòng hiện tại để xem số hàng / số cột có thay đổi không
        $curStmt = $pdo->prepare('SELECT total_rows, total_cols FROM rooms WHERE id = :id LIMIT 1');
        $curStmt->execute([':id' => $id]);
        $curRoom = $curStmt->fetch();

        if (!$curRoom) {
            $pdo->rollBack();
            sendJson(false, 'Không tìm thấy phòng chiếu cần cập nhật.', [], 404);
        }

        $dimensionsChanged = ((int)$curRoom['total_rows'] !== $totalRows) || ((int)$curRoom['total_cols'] !== $totalCols);

        if ($dimensionsChanged) {
            // Kiểm tra xem phòng đã có vé đặt hoặc ghế đang giữ chưa
            $usedStmt = $pdo->prepare("
                SELECT
                    (SELECT COUNT(*) FROM booking_seats bs INNER JOIN showtimes st ON st.id = bs.showtime_id WHERE st.room_id = :r1)
                  + (SELECT COUNT(*) FROM seat_holds sh INNER JOIN showtimes st2 ON st2.id = sh.showtime_id WHERE st2.room_id = :r2 AND sh.expires_at > NOW())
            ");
            $usedStmt->execute([':r1' => $id, ':r2' => $id]);

            if ((int)$usedStmt->fetchColumn() > 0) {
                $pdo->rollBack();
                sendJson(
                    false,
                    'Không thể thay đổi Số hàng / Số cột của phòng chiếu đã có vé bán hoặc ghế đang được giữ! Bạn chỉ có thể đổi Tên phòng, Loại màn hình hoặc Trạng thái.',
                    [],
                    409
                );
            }

            // Phòng chưa có vé bán -> Cập nhật cả kích thước và sinh lại sơ đồ ghế mới
            $stmt = $pdo->prepare("
                UPDATE rooms
                SET name        = :name,
                    total_rows  = :total_rows,
                    total_cols  = :total_cols,
                    screen_type = :screen_type,
                    status      = :status
                WHERE id = :id
            ");
            $stmt->execute([
                ':name'        => $name,
                ':total_rows'  => $totalRows,
                ':total_cols'  => $totalCols,
                ':screen_type' => $screenType,
                ':status'      => $status,
                ':id'          => $id,
            ]);

            $pdo->prepare('DELETE FROM seats WHERE room_id = :room_id')->execute([':room_id' => $id]);
            generateRoomSeats($pdo, $id, $totalRows, $totalCols);
            $pdo->commit();

            $newSeatCount = $totalRows * $totalCols;
            sendJson(true, "Đã cập nhật phòng chiếu \"{$name}\" và sinh lại sơ đồ {$newSeatCount} ghế ({$totalRows}×{$totalCols}) thành công!");
        }

        // Cập nhật thông tin phòng chiếu (giữ nguyên sơ đồ ghế hiện tại)
        $stmt = $pdo->prepare("
            UPDATE rooms
            SET name = :name,
                screen_type = :screen_type,
                status = :status
            WHERE id = :id
        ");
        $stmt->execute([
            ':name'        => $name,
            ':screen_type' => $screenType,
            ':status'      => $status,
            ':id'          => $id,
        ]);

        $pdo->commit();
        sendJson(true, "Đã cập nhật phòng chiếu \"{$name}\" thành công!");
    }

    // Thêm phòng chiếu mới và tự động sinh toàn bộ sơ đồ ghế trong 1 Transaction
    $stmt = $pdo->prepare("
        INSERT INTO rooms (name, total_rows, total_cols, screen_type, status)
        VALUES (:name, :total_rows, :total_cols, :screen_type, :status)
    ");
    $stmt->execute([
        ':name'        => $name,
        ':total_rows'  => $totalRows,
        ':total_cols'  => $totalCols,
        ':screen_type' => $screenType,
        ':status'      => $status,
    ]);

    $newRoomId = (int)$pdo->lastInsertId();
    generateRoomSeats($pdo, $newRoomId, $totalRows, $totalCols);

    $pdo->commit();

    $totalSeatsCreated = $totalRows * $totalCols;
    sendJson(
        true,
        "Đã tạo phòng chiếu \"{$name}\" và tự động sinh sơ đồ {$totalSeatsCreated} ghế thành công!",
        ['room_id' => $newRoomId],
        201
    );
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 3: Xóa phòng chiếu (Nếu chưa có vé đặt)
 * Endpoint: POST /api/admin/rooms.php?action=delete
 * ----------------------------------------------------------------------------
 */
function handleAdminDeleteRoom(): void
{
    requireMethod('POST');

    $input = getJsonInput();
    verifyCsrfToken($input);

    $id = (int)($input['id'] ?? 0);
    if ($id <= 0) {
        sendJson(false, 'Mã phòng chiếu không hợp lệ.', [], 400);
    }

    $pdo = getDB();

    // Kiểm tra xem phòng chiếu đã có suất chiếu nào bán vé chưa
    $checkStmt = $pdo->prepare("
        SELECT COUNT(b.id)
        FROM bookings b
        INNER JOIN showtimes st ON st.id = b.showtime_id
        WHERE st.room_id = :room_id
    ");
    $checkStmt->execute([':room_id' => $id]);

    if ((int)$checkStmt->fetchColumn() > 0) {
        sendJson(
            false,
            'Không thể xóa phòng chiếu đã có lịch sử bán vé! Bạn có thể chuyển trạng thái phòng sang "Bảo trì" (maintenance).',
            [],
            409
        );
    }

    $pdo->prepare('DELETE FROM rooms WHERE id = :id')->execute([':id' => $id]);

    sendJson(true, 'Đã xóa phòng chiếu thành công.');
}

