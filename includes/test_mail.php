<?php
// includes/test_mail.php
// Script kiểm thử nhanh cấu hình SMTP từ dòng lệnh (chỉ chạy qua CLI).
// Cách dùng: C:\xampp\php\php.exe includes/test_mail.php email_nhan@gmail.com

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(403);
    exit('Script nay chi duoc phep chay qua dong lenh (CLI).');
}

date_default_timezone_set('Asia/Ho_Chi_Minh');
require_once __DIR__ . '/mail_service.php';

$toEmail = trim((string)($argv[1] ?? ''));
if ($toEmail === '' || filter_var($toEmail, FILTER_VALIDATE_EMAIL) === false) {
    fwrite(STDERR, "Cach dung: C:\\xampp\\php\\php.exe includes/test_mail.php <email_nguoi_nhan>\n");
    exit(1);
}

$samplePayload = [
    'booking_code'     => 'CG-TEST-' . date('His'),
    'customer_name'    => 'Khách Hàng Kiểm Thử',
    'customer_email'   => $toEmail,
    'movie_title'      => 'Đêm Sao Rơi',
    'movie_genre'      => 'Giả tưởng',
    'duration_minutes' => 118,
    'age_rating'       => 'T13',
    'show_date'        => date('d/m/Y'),
    'start_clock'      => '19:30',
    'end_clock'        => '21:28',
    'room_name'        => 'Phòng 01 - Sông Hàn',
    'screen_type'      => '2D Tiêu chuẩn',
    'seat_snapshot'    => 'C5, C6',
    'payment_label'    => 'VietQR (Thử nghiệm)',
    'total_formatted'  => '180.000 đ',
    'booked_at_vi'     => date('d/m/Y H:i'),
];

$html = renderBookingConfirmationEmailHtml($samplePayload);
$text = renderBookingConfirmationEmailText($samplePayload);

$result = dispatchCineGoEmail(
    $toEmail,
    $samplePayload['customer_name'],
    '[CineGo Đà Nẵng] Kiểm thử gửi email xác nhận vé ' . $samplePayload['booking_code'],
    $html,
    $text,
    'test_' . $samplePayload['booking_code']
);

echo json_encode($result, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT) . PHP_EOL;
exit($result['sent'] || $result['mode'] === 'preview' ? 0 : 1);
