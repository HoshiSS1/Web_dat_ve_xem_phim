<?php
// includes/db.php

declare(strict_types=1);

// Cấu hình múi giờ và thông số kết nối MySQL
date_default_timezone_set('Asia/Ho_Chi_Minh');

define('DB_HOST', '127.0.0.1');
define('DB_PORT', '3306');
define('DB_NAME', 'cinego');
define('DB_USER', 'root');
define('DB_PASS', '');
define('DB_CHARSET', 'utf8mb4');

// Tự động bổ sung lịch chiếu 7 ngày tới khi gọi API khách
define('AUTO_SCHEDULE', true);

// Quản lý kết nối PDO dùng chung (Singleton)
class Database
{
    private static ?PDO $instance = null;

    private function __construct()
    {
    }

    private function __clone()
    {
    }

    // Trả về kết nối PDO duy nhất, khởi tạo nếu chưa có
    public static function getConnection(): PDO
    {
        if (self::$instance === null) {
            $dsn = sprintf(
                'mysql:host=%s;port=%s;dbname=%s;charset=%s',
                DB_HOST,
                DB_PORT,
                DB_NAME,
                DB_CHARSET
            );

            $options = [
                PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                PDO::ATTR_EMULATE_PREPARES   => false,
            ];

            try {
                self::$instance = new PDO($dsn, DB_USER, DB_PASS, $options);
                self::$instance->exec("SET time_zone = '+07:00'");
            } catch (PDOException $exception) {
                error_log('[CineGo DB] ' . $exception->getMessage());
                http_response_code(500);
                header('Content-Type: application/json; charset=utf-8');
                echo json_encode([
                    'success' => false,
                    'message' => 'Không thể kết nối CSDL CineGo. Vui lòng kiểm tra dịch vụ MySQL và cấu hình CSDL.'
                ], JSON_UNESCAPED_UNICODE);
                exit;
            }
        }

        return self::$instance;
    }
}

// Hàm tiện ích lấy kết nối PDO
function getDB(): PDO
{
    return Database::getConnection();
}

