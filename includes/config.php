<?php
// includes/config.php
// =========================================================================
// CẤU HÌNH NGHIỆP VỤ TẬP TRUNG (DỄ TÌM & SỬA KHI THAY ĐỔI QUY TẮC)
// =========================================================================

declare(strict_types=1);

// 1. CÔNG THỨC TÍNH TIỀN & PHỤ THU
define('BOOKING_SERVICE_FEE', 0.0);         // Phí dịch vụ cộng thêm cho MỖI ĐƠN (VNĐ). VD: 20000
define('SEAT_EXTRA_SURCHARGE', 0.0);        // Phụ thu cộng thêm cho MỖI GHẾ (VNĐ). VD: 20000
define('BOOKING_DISCOUNT_PERCENT', 0.0);    // Giảm giá theo phần trăm (%). VD: 10 (giảm 10%)
define('BOOKING_VAT_PERCENT', 0.0);         // Thuế VAT theo phần trăm (%). VD: 8 hoặc 10

// 2. QUY TẮC GIỮ GHẾ & HỦY VÉ
define('SEAT_HOLD_DURATION_SECONDS', 300);            // Thời gian giữ ghế tạm (300 giây = 5 phút)
define('MAX_HOLD_SEATS_PER_USER', 8);                 // Số ghế tối đa được chọn trong 1 lượt đặt
define('MIN_MINUTES_BEFORE_SHOWTIME_TO_CANCEL', 120); // Hủy vé trước giờ chiếu tối thiểu (120 phút = 2 tiếng)

// 3. KHUNG GIỜ TÍNH GIÁ VÉ (THEO GIỜ BẮT ĐẦU SUẤT CHIẾU)
define('TIME_SLOT_MORNING_END_HOUR', 12);   // Trước 12h00  -> Suất sáng (morning)
define('TIME_SLOT_AFTERNOON_END_HOUR', 17); // 12h00 - 17h00 -> Suất chiều (afternoon), từ 17h00 -> Suất tối (evening)

// 4. ĐỊNH DẠNG MÃ VÉ
define('BOOKING_CODE_PREFIX', 'CG');        // Tiền tố mã vé điện tử (VD: CG-20261215-XXXXXX)

// 5. CẤU HÌNH GỬI EMAIL XÁC NHẬN ĐẶT VÉ / HỦY VÉ (SMTP THUẦN PHP)
// Để giữ bí mật mật khẩu ứng dụng Gmail (không đẩy lên Git), hãy sao chép file
// includes/mail_config.example.php -> includes/mail_config.local.php rồi điền thông tin SMTP vào đó.
$localMailConfigPath = __DIR__ . '/mail_config.local.php';
if (is_file($localMailConfigPath)) {
    require_once $localMailConfigPath;
}

if (!defined('MAIL_ENABLED')) {
    define('MAIL_ENABLED', false);                     // Đổi thành true trong mail_config.local.php để gửi SMTP thật
}
if (!defined('MAIL_SMTP_HOST')) {
    define('MAIL_SMTP_HOST', 'smtp.gmail.com');        // Máy chủ SMTP (Gmail: smtp.gmail.com)
}
if (!defined('MAIL_SMTP_PORT')) {
    define('MAIL_SMTP_PORT', 587);                     // 587 (STARTTLS) hoặc 465 (SSL)
}
if (!defined('MAIL_SMTP_ENCRYPTION')) {
    define('MAIL_SMTP_ENCRYPTION', 'tls');             // 'tls' (cổng 587), 'ssl' (cổng 465), hoặc 'none'
}
if (!defined('MAIL_SMTP_USERNAME')) {
    define('MAIL_SMTP_USERNAME', '');                  // Email đăng nhập SMTP (VD: cinego.danang@gmail.com)
}
if (!defined('MAIL_SMTP_PASSWORD')) {
    define('MAIL_SMTP_PASSWORD', '');                  // Mật khẩu ứng dụng 16 ký tự (App Password)
}
if (!defined('MAIL_FROM_ADDRESS')) {
    define('MAIL_FROM_ADDRESS', '');                   // Địa chỉ người gửi (để trống sẽ tự dùng MAIL_SMTP_USERNAME)
}
if (!defined('MAIL_FROM_NAME')) {
    define('MAIL_FROM_NAME', 'CineGo Đà Nẵng');        // Tên hiển thị người gửi
}
if (!defined('MAIL_SMTP_TIMEOUT')) {
    define('MAIL_SMTP_TIMEOUT', 8);                    // Timeout kết nối SMTP (giây) để không làm treo thao tác đặt vé
}
if (!defined('MAIL_SKIP_DEMO_DOMAINS')) {
    define('MAIL_SKIP_DEMO_DOMAINS', true);            // Không gửi SMTP thật tới email mẫu (@cinego.vn, @example.com) để tránh lỗi bounce
}
if (!defined('MAIL_SAVE_PREVIEW_FALLBACK')) {
    define('MAIL_SAVE_PREVIEW_FALLBACK', true);        // Lưu bản xem trước HTML tại storage/mail_previews/ khi chưa bật SMTP hoặc email mẫu
}
