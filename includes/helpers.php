<?php
// includes/helpers.php

declare(strict_types=1);

require_once __DIR__ . '/config.php';

// Cấu hình CORS cho origin nội bộ (localhost / 127.0.0.1)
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

// Trả phản hồi JSON chuẩn và dừng script
function sendJson(bool $success, string $message, array $data = [], int $statusCode = 200): void
{
    http_response_code($statusCode);
    header('Content-Type: application/json; charset=utf-8');
    header('Cache-Control: no-store, no-cache, must-revalidate, max-age=0');

    $response = [
        'success' => $success,
        'message' => $message,
        'data'    => $data
    ];

    echo json_encode($response, JSON_UNESCAPED_UNICODE);
    exit;
}

// Đọc dữ liệu đầu vào từ JSON body hoặc $_POST
function getJsonInput(): array
{
    $rawBody = file_get_contents('php://input');

    if ($rawBody !== false && trim($rawBody) !== '') {
        $decoded = json_decode($rawBody, true);
        if (json_last_error() === JSON_ERROR_NONE && is_array($decoded)) {
            return $decoded;
        }
    }

    return $_POST;
}

// Kiểm tra phương thức HTTP của request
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

// Chuẩn hóa chuỗi đầu vào (cắt khoảng trắng thừa)
function cleanInput(mixed $value): string
{
    if (!is_string($value) && !is_numeric($value)) {
        return '';
    }
    return trim((string)$value);
}

// Escape chuỗi HTML chống XSS
function escapeHtml(?string $value): string
{
    if ($value === null) {
        return '';
    }
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

// Xác định khung giờ chiếu (morning, afternoon, evening, weekend) từ start_time
function getTimeSlotFromDateTime(string $startTime): string
{
    $timestamp = strtotime($startTime);
    if ($timestamp === false) {
        return 'evening';
    }

    $dayOfWeek = (int)date('N', $timestamp);
    if ($dayOfWeek >= 6) {
        return 'weekend';
    }

    $hour = (int)date('G', $timestamp);
    if ($hour < TIME_SLOT_MORNING_END_HOUR) {
        return 'morning';
    }
    if ($hour < TIME_SLOT_AFTERNOON_END_HOUR) {
        return 'afternoon';
    }
    return 'evening';
}

// Trả về nhãn tiếng Việt cho khung giờ chiếu
function getTimeSlotLabel(string $timeSlot): string
{
    return match ($timeSlot) {
        'morning'   => 'Suất sáng',
        'afternoon' => 'Suất chiều',
        'evening'   => 'Suất tối',
        'weekend'   => 'Cuối tuần',
        default     => 'Tiêu chuẩn',
    };
}
