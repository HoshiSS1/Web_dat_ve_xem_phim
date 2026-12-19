<?php
// includes/mail_config.example.php
// =========================================================================
// HƯỚNG DẪN BẬT GỬI EMAIL XÁC NHẬN VÉ QUA GMAIL SMTP (KHÔNG CẦN THƯ VIỆN NGOÀI)
// =========================================================================
// Bước 1: Sao chép file này thành: includes/mail_config.local.php
//         (File mail_config.local.php đã nằm trong .gitignore để không lộ mật khẩu).
// Bước 2: Bật Xác minh 2 bước (2-Step Verification) cho tài khoản Google của bạn.
// Bước 3: Tạo "Mật khẩu ứng dụng" (App Password) tại:
//         https://myaccount.google.com/apppasswords
//         Chọn tên ứng dụng (VD: "CineGo Local") và lấy chuỗi 16 ký tự.
// Bước 4: Điền email Gmail và 16 ký tự App Password vào bên dưới, đặt MAIL_ENABLED = true.
// Bước 5: Chạy thử bằng lệnh PowerShell tại thư mục gốc dự án:
//         C:\xampp\php\php.exe includes/test_mail.php email_nhan_thu@gmail.com

declare(strict_types=1);

define('MAIL_ENABLED', true);

define('MAIL_SMTP_HOST', 'smtp.gmail.com');
define('MAIL_SMTP_PORT', 587);           // 587 cho 'tls' (khuyên dùng) hoặc 465 cho 'ssl'
define('MAIL_SMTP_ENCRYPTION', 'tls');   // 'tls' hoặc 'ssl'

define('MAIL_SMTP_USERNAME', 'your_email@gmail.com');
define('MAIL_SMTP_PASSWORD', 'xxxx xxxx xxxx xxxx'); // App Password 16 ký tự (có thể viết liền không dấu cách)

define('MAIL_FROM_ADDRESS', 'your_email@gmail.com');
define('MAIL_FROM_NAME', 'CineGo Đà Nẵng');

define('MAIL_SMTP_TIMEOUT', 8);
define('MAIL_SKIP_DEMO_DOMAINS', true);
define('MAIL_SAVE_PREVIEW_FALLBACK', true);
