<?php
// api/seats.php

declare(strict_types=1);

require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/seat_service.php';

startSecureSession();

$action = $_GET['action'] ?? 'map';

try {
    switch ($action) {
        case 'map':
            handleGetSeatMap();
            break;

        case 'hold':
            handleHoldSeat();
            break;

        case 'release':
            handleReleaseSeat();
            break;

        case 'release_all':
            handleReleaseAllSeats();
            break;

        case 'cleanup':
            handleCleanupExpiredHolds();
            break;

        default:
            sendJson(false, 'Yêu cầu thao tác không hợp lệ. Vui lòng tải lại trang và thử lại.', [], 400);
    }
} catch (PDOException $pdoEx) {
    error_log('[CineGo Seats PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi cơ sở dữ liệu khi xử lý sơ đồ ghế.', [], 500);
} catch (Throwable $ex) {
    error_log('[CineGo Seats] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi hệ thống khi xử lý ghế.', [], 500);
}

// Lấy sơ đồ ghế của một suất chiếu
function handleGetSeatMap(): void
{
    requireMethod('GET');

    $showtimeId = filter_input(INPUT_GET, 'showtime_id', FILTER_VALIDATE_INT);
    if (!$showtimeId || $showtimeId <= 0) {
        sendJson(false, 'Mã suất chiếu không hợp lệ.', [], 400);
    }

    $pdo = getDB();
    $currentUser = getCurrentUser();
    session_write_close();
    $currentUserId = $currentUser ? (int)$currentUser['id'] : null;

    $mapData = getShowtimeSeatMap($pdo, $showtimeId, $currentUserId);

    sendJson(true, 'Tải sơ đồ ghế thành công.', $mapData);
}

// Giữ ghế tạm thời 5 phút cho thành viên đang đăng nhập
function handleHoldSeat(): void
{
    requireMethod('POST');

    $user = requireLogin();
    $input = getJsonInput();
    verifyCsrfToken($input);
    session_write_close();

    $showtimeId = (int)($input['showtime_id'] ?? 0);
    $seatId     = (int)($input['seat_id'] ?? 0);

    if ($showtimeId <= 0 || $seatId <= 0) {
        sendJson(false, 'Dữ liệu suất chiếu hoặc mã ghế không hợp lệ.', [], 400);
    }

    $pdo = getDB();
    $userId = (int)$user['id'];

    $result = holdSeatWithTransaction($pdo, $showtimeId, $seatId, $userId);
    $mapData = getShowtimeSeatMap($pdo, $showtimeId, $userId);

    sendJson(
        $result['success'],
        $result['message'],
        $mapData,
        $result['status_code']
    );
}

// Nhả 1 ghế đang giữ của thành viên hiện tại
function handleReleaseSeat(): void
{
    requireMethod('POST');

    $user = requireLogin();
    $input = getJsonInput();
    verifyCsrfToken($input);
    session_write_close();

    $showtimeId = (int)($input['showtime_id'] ?? 0);
    $seatId     = (int)($input['seat_id'] ?? 0);

    if ($showtimeId <= 0 || $seatId <= 0) {
        sendJson(false, 'Dữ liệu suất chiếu hoặc mã ghế không hợp lệ.', [], 400);
    }

    $pdo = getDB();
    $userId = (int)$user['id'];

    $result = releaseSeatWithTransaction($pdo, $showtimeId, $seatId, $userId);
    $mapData = getShowtimeSeatMap($pdo, $showtimeId, $userId);

    sendJson(
        $result['success'],
        $result['message'],
        $mapData,
        $result['status_code']
    );
}

// Nhả toàn bộ ghế đang giữ của thành viên trong suất chiếu
function handleReleaseAllSeats(): void
{
    requireMethod('POST');

    $user = requireLogin();
    $input = getJsonInput();
    verifyCsrfToken($input);
    session_write_close();

    $showtimeId = (int)($input['showtime_id'] ?? 0);
    if ($showtimeId <= 0) {
        sendJson(false, 'Mã suất chiếu không hợp lệ.', [], 400);
    }

    $pdo = getDB();
    $userId = (int)$user['id'];

    $releasedCount = releaseAllMySeatsInShowtime($pdo, $showtimeId, $userId);
    $mapData = getShowtimeSeatMap($pdo, $showtimeId, $userId);

    sendJson(true, "Đã bỏ chọn {$releasedCount} ghế đang giữ. Mời bạn chọn lại vị trí mới trên sơ đồ.", $mapData);
}

// Dọn dẹp các ghế giữ tạm quá hạn (chỉ dành cho admin)
function handleCleanupExpiredHolds(): void
{
    requireMethod('POST');
    requireAdmin();
    $input = getJsonInput();
    verifyCsrfToken($input);
    session_write_close();

    $pdo = getDB();
    $deletedCount = cleanupExpiredSeatHolds($pdo);

    sendJson(true, "Đã giải phóng {$deletedCount} ghế giữ tạm quá hạn 5 phút.", [
        'deleted_count' => $deletedCount,
        'cleaned_at'    => date('Y-m-d H:i:s'),
    ]);
}

