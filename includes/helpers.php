<?php
/**
 * ============================================================================
 * TÊN FILE: includes/helpers.php
 * MỤC ĐÍCH: Cung cấp các hàm tiện ích dùng chung cho toàn bộ các API của hệ thống
 *           như: trả về phản hồi JSON chuẩn, đọc dữ liệu JSON từ request body,
 *           kiểm tra phương thức HTTP (GET/POST), làm sạch chuỗi, chống XSS,
 *           và xác định khung giờ chiếu (time_slot) để tính giá vé.
 * AI GỌI FILE NÀY: Được gọi (require_once) bởi tất cả các file trong api/ và includes/.
 * ĐẦU VÀO: Các tham số truyền vào từng hàm tiện ích.
 * ĐẦU RA: Dữ liệu đã xử lý hoặc chuỗi JSON chuẩn xuất ra trình duyệt.
 * ============================================================================
 */

declare(strict_types=1);

// Hỗ trợ CORS an toàn: chỉ cho phép các Origin nội bộ (localhost / 127.0.0.1), không phản chiếu Origin tùy ý kèm Cookie
if (PHP_SAPI !== 'cli') {
    $origin = $_SERVER['HTTP_ORIGIN'] ?? '';
    if ($origin !== '' && preg_match('#^https?://(localhost|127\.0\.0\.1)(:\d+)?$#i', $origin)) {
        header('Access-Control-Allow-Origin: ' . $origin);
        header('Access-Control-Allow-Credentials: true');
        header('Vary: Origin');
        header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
        header('Access-Control-Allow-Headers: Content-Type, X-CSRF-Token, Accept, X-Requested-With');
    }

    if (strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET') === 'OPTIONS') {
        http_response_code(204);
        exit;
    }
}

/**
 * Gửi phản hồi JSON thống nhất về cho trình duyệt (Fetch API) và kết thúc script.
 *
 * @param bool   $success    Trạng thái xử lý: true (thành công), false (thất bại)
 * @param string $message    Thông báo rõ ràng bằng tiếng Việt cho người dùng
 * @param array  $data       Dữ liệu đính kèm trả về cho client (tùy chọn)
 * @param int    $statusCode Mã trạng thái HTTP (200: OK, 400: Bad Request, 401: Unauthorized, 403: Forbidden, 500: Server Error)
 * @return void
 */
function sendJson(bool $success, string $message, array $data = [], int $statusCode = 200): void
{
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    // Ngăn trình duyệt lưu đệm (cache) kết quả của các API động
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');

    $response = [
        'success' => $success,
        'message' => $message,
        'data'    => $data
    ];

    echo json_encode($response, JSON_UNESCAPED_UNICODE);
    exit;
}

/**
 * Đọc dữ liệu đầu vào từ Fetch API (hỗ trợ cả JSON body và form POST truyền thống).
 *
 * @return array Mảng kết hợp chứa dữ liệu do client gửi lên
 */
function getJsonInput(): array
{
    // Bước 1: Đọc luồng dữ liệu thô từ phần thân (body) của HTTP request
    $rawBody = file_get_contents('php://input');

    if ($rawBody !== false && trim($rawBody) !== '') {
        $decoded = json_decode($rawBody, true);
        if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
            return $decoded;
        }
    }

    // Bước 2: Nếu không phải JSON thì lấy từ mảng $_POST mặc định của PHP
    return $_POST;
}

/**
 * Bắt buộc request phải sử dụng đúng phương thức HTTP (VD: 'POST' hoặc 'GET').
 * Nếu sai phương thức sẽ lập tức trả về lỗi 405 Method Not Allowed.
 *
 * @param string $expectedMethod Phương thức mong đợi ('GET', 'POST', 'PUT', 'DELETE')
 * @return void
 */
function requireMethod(string $expectedMethod): void
{
    $currentMethod = strtoupper($_SERVER['REQUEST_METHOD'] ?? 'GET');
    if ($currentMethod !== strtoupper($expectedMethod)) {
        sendJson(
            false,
            sprintf('Phương thức %s không được phép. API này yêu cầu phương thức %s.', $currentMethod, $expectedMethod),
            [],
            405
        );
    }
}

/**
 * Cắt bỏ khoảng trắng thừa ở 2 đầu chuỗi đầu vào.
 *
 * @param mixed $value Giá trị cần làm sạch
 * @return string Chuỗi đã cắt khoảng trắng
 */
function cleanInput(mixed $value): string
{
    if (!is_string($value) && !is_numeric($value)) {
        return '';
    }
    return trim((string)$value);
}

/**
 * Escape dữ liệu trước khi in ra HTML để chống tấn công XSS (Cross-Site Scripting).
 * Chuyển đổi các ký tự đặc biệt như <, >, &, ", ' thành thực thể HTML an toàn.
 *
 * @param string|null $value Chuỗi cần hiển thị ra HTML
 * @return string Chuỗi an toàn đã được mã hóa HTML entities
 */
function escapeHtml(?string $value): string
{
    if ($value === null) {
        return '';
    }
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

/**
 * Xác định khung giờ (time_slot) của một suất chiếu dựa vào thời điểm bắt đầu (start_time).
 * Quy tắc áp dụng thống nhất toàn rạp CineGo:
 *   - Bước 1: Nếu ngày chiếu rơi vào Thứ 7 (6) hoặc Chủ Nhật (7) -> 'weekend' (Cuối tuần).
 *   - Bước 2: Nếu là ngày thường (Thứ 2 đến Thứ 6):
 *       + Trước 12:00 trưa (giờ < 12)        -> 'morning' (Suất Sáng)
 *       + Từ 12:00 đến trước 17:00 (12..16) -> 'afternoon' (Suất Chiều)
 *       + Từ 17:00 trở đi (giờ >= 17)       -> 'evening' (Suất Tối)
 *
 * @param string $startTime Chuỗi DATETIME từ MySQL (VD: '2026-11-02 19:30:00')
 * @return string Giá trị time_slot ('morning' | 'afternoon' | 'evening' | 'weekend')
 */
function getTimeSlotFromDateTime(string $startTime): string
{
    $timestamp = strtotime($startTime);
    if ($timestamp === false) {
        return 'evening';
    }

    // Lấy thứ trong tuần theo chuẩn ISO-8601 (1 = Thứ Hai ... 6 = Thứ Bảy, 7 = Chủ Nhật)
    $dayOfWeek = (int)date('N', $timestamp);
    if ($dayOfWeek >= 6) {
        return 'weekend';
    }

    // Lấy giờ theo định dạng 24h (0..23)
    $hour = (int)date('G', $timestamp);
    if ($hour < 12) {
        return 'morning';
    }
    if ($hour < 17) {
        return 'afternoon';
    }
    return 'evening';
}

/**
 * Trả về tên hiển thị tiếng Việt của khung giờ chiếu
 *
 * @param string $timeSlot Mã khung giờ ('morning' | 'afternoon' | 'evening' | 'weekend')
 * @return string Nhãn tiếng Việt dễ hiểu cho người dùng
 */
function getTimeSlotLabel(string $timeSlot): string
{
    return match ($timeSlot) {
        'morning'   => 'Suất Sáng',
        'afternoon' => 'Suất Chiều',
        'evening'   => 'Suất Tối',
        'weekend'   => 'Cuối Tuần',
        default     => 'Tiêu Chuẩn',
    };
}
