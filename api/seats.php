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

/**
 * ----------------------------------------------------------------------------
 * HÀM 1: Lấy sơ đồ ghế của một suất chiếu (Hỗ trợ cả Khách và Thành viên)
 * Endpoint: GET /api/seats.php?action=map&showtime_id=7
 * ----------------------------------------------------------------------------
 */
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

/**
 * ----------------------------------------------------------------------------
 * HÀM 2: Giữ ghế tạm thời 5 phút (Chỉ dành cho Thành viên đã đăng nhập)
 * Endpoint: POST /api/seats.php?action=hold
 * Body JSON: {"showtime_id": 7, "seat_id": 22}
 * ----------------------------------------------------------------------------
 */
function handleHoldSeat(): void
{
    requireMethod('POST');

    // Bước 1: Kiểm tra bắt buộc phải đăng nhập và kiểm tra CSRF Token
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

    // Bước 2: Gọi hàm giữ ghế có sử dụng TRANSACTION + SELECT ... FOR UPDATE
    $result = holdSeatWithTransaction($pdo, $showtimeId, $seatId, $userId);

    // Bước 3: Lấy lại sơ đồ ghế mới nhất sau khi thao tác để giao diện đồng bộ ngay lập tức
    $mapData = getShowtimeSeatMap($pdo, $showtimeId, $userId);

    sendJson(
        $result['success'],
        $result['message'],
        $mapData,
        $result['status_code']
    );
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 3: Nhả (Bỏ chọn) 1 ghế đang giữ của chính mình
 * Endpoint: POST /api/seats.php?action=release
 * Body JSON: {"showtime_id": 7, "seat_id": 22}
 * ----------------------------------------------------------------------------
 */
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

/**
 * ----------------------------------------------------------------------------
 * HÀM 4: Nhả toàn bộ các ghế đang giữ của người dùng hiện tại trong suất chiếu
 * Endpoint: POST /api/seats.php?action=release_all
 * Body JSON: {"showtime_id": 7}
 * ----------------------------------------------------------------------------
 */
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

/**
 * ----------------------------------------------------------------------------
 * HÀM 5: Dọn dẹp các ghế giữ tạm đã quá hạn 5 phút (Chỉ dành cho Admin qua POST)
 * Endpoint: POST /api/seats.php?action=cleanup
 * ----------------------------------------------------------------------------
 */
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

