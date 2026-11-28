<?php
/**
 * ============================================================================
 * TÊN FILE: api/bookings.php
 * MỤC ĐÍCH: Cung cấp các API Đặt vé, Xem chi tiết mã vé, Xem danh sách "Vé của tôi",
 *           và Hủy vé (khi còn cách giờ chiếu ít nhất 2 tiếng).
 * AI GỌI FILE NÀY:
 *   - public/booking.html       (Thanh toán mô phỏng & Xác nhận đặt vé)
 *   - public/ticket-result.html (Hiển thị mã vé vừa đặt thành công)
 *   - public/my-tickets.html    (Xem lại "Vé của tôi" & Hủy vé)
 * ĐẦU VÀO:
 *   - POST ?action=confirm : {"showtime_id": 7, "payment_method": "SIMULATED_QR"}
 *   - GET  ?action=detail&code=CG-...
 *   - GET  ?action=my_tickets
 *   - POST ?action=cancel  : {"booking_id": 1}
 * ĐẦU RA: JSON chuẩn {"success": true/false, "message": "...", "data": {...}}
 * ============================================================================
 */

declare(strict_types=1);

require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/seat_service.php';

startSecureSession();

$action = $_GET['action'] ?? 'my_tickets';

try {
    switch ($action) {
        case 'confirm':
            handleConfirmBooking();
            break;

        case 'detail':
            handleGetBookingDetail();
            break;

        case 'my_tickets':
            handleGetMyTickets();
            break;

        case 'cancel':
            handleCancelBooking();
            break;

        default:
            sendJson(false, 'Hành động (action) không hợp lệ trong api/bookings.php.', [], 400);
    }
} catch (PDOException $pdoEx) {
    error_log('[CineGo Bookings PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi cơ sở dữ liệu khi xử lý đặt vé.', [], 500);
} catch (Throwable $ex) {
    error_log('[CineGo Bookings] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi hệ thống khi xử lý đơn vé.', [], 500);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 1: Xác nhận thanh toán mô phỏng và tạo đơn vé trong MỘT Transaction
 * Endpoint: POST /api/bookings.php?action=confirm
 * Body JSON: {"showtime_id": 7, "payment_method": "SIMULATED_QR"}
 * ----------------------------------------------------------------------------
 */
function handleConfirmBooking(): void
{
    requireMethod('POST');

    // Bước 1: Kiểm tra đăng nhập và CSRF Token
    $user = requireLogin();
    $input = getJsonInput();
    verifyCsrfToken($input);
    session_write_close();

    $showtimeId    = (int)($input['showtime_id'] ?? 0);
    $paymentMethod = cleanInput($input['payment_method'] ?? 'SIMULATED_QR');
    $expectedSeats = [];
    if (isset($input['seat_ids']) && is_array($input['seat_ids'])) {
        foreach ($input['seat_ids'] as $sid) {
            $sidInt = (int)$sid;
            if ($sidInt > 0) {
                $expectedSeats[] = $sidInt;
            }
        }
    }

    if ($showtimeId <= 0) {
        sendJson(false, 'Mã suất chiếu không hợp lệ.', [], 400);
    }

    $pdo = getDB();
    $userId = (int)$user['id'];

    // Bước 2: Gọi hàm confirmBookingWithTransaction thực hiện trọn gói trong 1 Transaction
    $result = confirmBookingWithTransaction($pdo, $showtimeId, $userId, $paymentMethod, $expectedSeats);

    if (!$result['success']) {
        sendJson(false, $result['message'], [], $result['status_code']);
    }

    sendJson(true, $result['message'], [
        'booking' => $result['booking']
    ], $result['status_code']);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 2: Lấy thông tin chi tiết 1 vé theo mã vé (booking_code)
 * Endpoint: GET /api/bookings.php?action=detail&code=CG-261101-A8F2
 * ----------------------------------------------------------------------------
 */
function handleGetBookingDetail(): void
{
    requireMethod('GET');

    $user = requireLogin();
    $bookingCode = cleanInput($_GET['code'] ?? '');

    if ($bookingCode === '') {
        sendJson(false, 'Vui lòng cung cấp mã vé (code).', [], 400);
    }

    $pdo = getDB();
    $stmt = $pdo->prepare("
        SELECT
            b.id AS booking_id,
            b.booking_code,
            b.user_id,
            b.showtime_id,
            b.seat_snapshot,
            b.total_amount,
            b.payment_method,
            b.status,
            b.booked_at,
            b.cancelled_at,
            u.full_name AS customer_name,
            u.email AS customer_email,
            u.phone AS customer_phone,
            st.start_time,
            st.end_time,
            TIMESTAMPDIFF(MINUTE, NOW(), st.start_time) AS minutes_until_start,
            m.id AS movie_id,
            m.title AS movie_title,
            m.genre AS movie_genre,
            m.duration_minutes,
            m.age_rating,
            m.poster_url,
            r.name AS room_name,
            r.screen_type
        FROM bookings b
        INNER JOIN users u ON u.id = b.user_id
        INNER JOIN showtimes st ON st.id = b.showtime_id
        INNER JOIN movies m ON m.id = st.movie_id
        INNER JOIN rooms r ON r.id = st.room_id
        WHERE b.booking_code = :code
        LIMIT 1
    ");
    $stmt->execute([':code' => $bookingCode]);
    $ticket = $stmt->fetch();

    if (!$ticket) {
        sendJson(false, 'Không tìm thấy vé với mã này. Bạn có thể kiểm tra lại danh sách trong mục Vé của tôi.', [], 404);
    }

    // Chỉ chủ sở hữu vé hoặc Admin mới được xem chi tiết vé
    if ((int)$ticket['user_id'] !== (int)$user['id'] && $user['role'] !== 'admin') {
        sendJson(false, 'Vé này thuộc về một tài khoản khác. Vui lòng đăng nhập đúng tài khoản đã đặt vé để xem.', [], 403);
    }

    $minutesUntilStart = (int)$ticket['minutes_until_start'];
    $canCancel = ($ticket['status'] === 'paid') && ($minutesUntilStart >= MIN_MINUTES_BEFORE_SHOWTIME_TO_CANCEL);

    $ticket['booking_id']          = (int)$ticket['booking_id'];
    $ticket['total_amount']        = (float)$ticket['total_amount'];
    $ticket['minutes_until_start'] = $minutesUntilStart;
    $ticket['can_cancel']          = $canCancel;
    $ticket['show_date']           = date('d/m/Y', strtotime((string)$ticket['start_time']));
    $ticket['start_clock']         = date('H:i', strtotime((string)$ticket['start_time']));
    $ticket['end_clock']           = date('H:i', strtotime((string)$ticket['end_time']));
    $ticket['time_slot_label']     = getTimeSlotLabel(getTimeSlotFromDateTime((string)$ticket['start_time']));

    sendJson(true, 'Tải thông tin vé điện tử thành công.', [
        'ticket' => $ticket
    ]);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 3: Lấy danh sách "Vé của tôi" của Thành viên đang đăng nhập
 * Endpoint: GET /api/bookings.php?action=my_tickets
 * ----------------------------------------------------------------------------
 */
function handleGetMyTickets(): void
{
    requireMethod('GET');

    $user = requireLogin();
    $pdo = getDB();

    $stmt = $pdo->prepare("
        SELECT
            b.id AS booking_id,
            b.booking_code,
            b.showtime_id,
            b.seat_snapshot,
            b.total_amount,
            b.payment_method,
            b.status,
            b.booked_at,
            b.cancelled_at,
            st.start_time,
            st.end_time,
            TIMESTAMPDIFF(MINUTE, NOW(), st.start_time) AS minutes_until_start,
            m.id AS movie_id,
            m.title AS movie_title,
            m.genre AS movie_genre,
            m.duration_minutes,
            m.age_rating,
            m.poster_url,
            r.name AS room_name,
            r.screen_type
        FROM bookings b
        INNER JOIN showtimes st ON st.id = b.showtime_id
        INNER JOIN movies m ON m.id = st.movie_id
        INNER JOIN rooms r ON r.id = st.room_id
        WHERE b.user_id = :user_id
        ORDER BY b.booked_at DESC, b.id DESC
    ");
    $stmt->execute([':user_id' => (int)$user['id']]);
    $rows = $stmt->fetchAll();

    $tickets = [];
    foreach ($rows as $row) {
        $minutesUntilStart = (int)$row['minutes_until_start'];
        $canCancel = ($row['status'] === 'paid') && ($minutesUntilStart >= MIN_MINUTES_BEFORE_SHOWTIME_TO_CANCEL);

        $tickets[] = [
            'booking_id'          => (int)$row['booking_id'],
            'booking_code'        => (string)$row['booking_code'],
            'showtime_id'         => (int)$row['showtime_id'],
            'movie_id'            => (int)$row['movie_id'],
            'movie_title'         => (string)$row['movie_title'],
            'movie_genre'         => (string)$row['movie_genre'],
            'duration_minutes'    => (int)$row['duration_minutes'],
            'age_rating'          => (string)$row['age_rating'],
            'poster_url'          => (string)$row['poster_url'],
            'room_name'           => (string)$row['room_name'],
            'screen_type'         => (string)$row['screen_type'],
            'seat_snapshot'       => (string)$row['seat_snapshot'],
            'total_amount'        => (float)$row['total_amount'],
            'payment_method'      => (string)$row['payment_method'],
            'status'              => (string)$row['status'],
            'booked_at'           => date('d/m/Y H:i', strtotime((string)$row['booked_at'])),
            'cancelled_at'        => $row['cancelled_at'] ? date('d/m/Y H:i', strtotime((string)$row['cancelled_at'])) : null,
            'start_time'          => (string)$row['start_time'],
            'show_date'           => date('d/m/Y', strtotime((string)$row['start_time'])),
            'start_clock'         => date('H:i', strtotime((string)$row['start_time'])),
            'end_clock'           => date('H:i', strtotime((string)$row['end_time'])),
            'minutes_until_start' => $minutesUntilStart,
            'can_cancel'          => $canCancel,
        ];
    }

    sendJson(true, 'Tải danh sách vé của bạn thành công.', [
        'tickets' => $tickets,
        'total'   => count($tickets)
    ]);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 4: Hủy vé (Chỉ hủy được khi còn cách giờ chiếu ít nhất 2 tiếng)
 * Endpoint: POST /api/bookings.php?action=cancel
 * Body JSON: {"booking_id": 1}
 * ----------------------------------------------------------------------------
 */
function handleCancelBooking(): void
{
    requireMethod('POST');

    $user = requireLogin();
    $input = getJsonInput();
    verifyCsrfToken($input);
    session_write_close();

    $bookingId = (int)($input['booking_id'] ?? 0);
    if ($bookingId <= 0) {
        sendJson(false, 'Mã đơn vé cần hủy không hợp lệ.', [], 400);
    }

    $pdo = getDB();
    $result = cancelBookingWithTransaction($pdo, $bookingId, (int)$user['id']);

    sendJson(
        $result['success'],
        $result['message'],
        [],
        $result['status_code']
    );
}

