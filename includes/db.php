<?php
/**
 * ============================================================================
 * TÊN FILE: includes/db.php
 * MỤC ĐÍCH: Quản lý kết nối Cơ sở dữ liệu MySQL bằng PDO theo mẫu Singleton.
 *           Đảm bảo trong suốt 1 vòng đời request HTTP chỉ tạo duy nhất 1 kết
 *           nối tới MySQL, giúp tiết kiệm tài nguyên và giữ đúng ngữ cảnh
 *           khi sử dụng Transaction (beginTransaction / commit / rollBack).
 * AI GỌI FILE NÀY: Tất cả các file trong thư mục api/, includes/ và các trang
 *                  cần truy vấn CSDL thông qua require_once.
 * ĐẦU VÀO: Các hằng số cấu hình DB_HOST, DB_NAME, DB_USER, DB_PASS.
 * ĐẦU RA: Đối tượng PDO kết nối thành công, hoặc trả về JSON lỗi 500 và dừng
 *         chương trình nếu không thể kết nối CSDL.
 * ============================================================================
 */

declare(strict_types=1);

// Thiết lập múi giờ Việt Nam (GMT+7) cho toàn bộ ứng dụng PHP
// Rất quan trọng để đồng bộ thời gian giữ ghế 5 phút (expires_at) với MySQL
date_default_timezone_set('Asia/Ho_Chi_Minh');

// Cấu hình thông số kết nối MySQL mặc định trên XAMPP
define('DB_HOST', '127.0.0.1');
define('DB_PORT', '3306');
define('DB_NAME', 'cinego');
define('DB_USER', 'root');
define('DB_PASS', ''); // Mặc định XAMPP để trống mật khẩu root
define('DB_CHARSET', 'utf8mb4');

/**
 * Lớp Database cài đặt mẫu thiết kế Singleton (Độc bản)
 */
class Database
{
    /**
     * Biến tĩnh lưu trữ thực thể PDO duy nhất trong suốt 1 lần chạy script
     * @var PDO|null
     */
    private static ?PDO $instance = null;

    /**
     * Đặt hàm khởi tạo là private để ngăn bên ngoài dùng từ khóa "new Database()"
     */
    private function __construct()
    {
    }

    /**
     * Ngăn việc nhân bản (clone) đối tượng Singleton
     */
    private function __clone()
    {
    }

    /**
     * Lấy đối tượng kết nối PDO duy nhất. Nếu chưa có thì khởi tạo mới.
     *
     * @return PDO Đối tượng kết nối CSDL đã cấu hình đầy đủ.
     */
    public static function getConnection(): PDO
    {
        // Bước 1: Kiểm tra xem kết nối đã được tạo trước đó trong request này chưa.
        // Tại sao làm vậy: Nếu 1 API gọi 3 hàm kiểm tra khác nhau, cả 3 hàm phải dùng
        // chung 1 kết nối PDO thì mới nằm trong cùng 1 Transaction (giao dịch) được.
        if (self::$instance === null) {
            $dsn = sprintf(
                'mysql:host=%s;port=%s;dbname=%s;charset=%s',
                DB_HOST,
                DB_PORT,
                DB_NAME,
                DB_CHARSET
            );

            // Bước 2: Thiết lập các tùy chọn an toàn và chuẩn mực cho PDO
            $options = [
                // Bật chế độ ném ngoại lệ (PDOException) khi có lỗi SQL để bắt bằng try/catch
                PDO::ATTR_ERRMODE            => PDO::ERRMODE_EXCEPTION,
                // Trả kết quả truy vấn về dạng mảng kết hợp (associative array: ['id' => 1, ...])
                PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
                // Tắt chế độ giả lập Prepared Statement: buộc MySQL thực thi Prepared Statement thật
                // ở tầng CSDL để chống SQL Injection triệt để và trả đúng kiểu dữ liệu số
                PDO::ATTR_EMULATE_PREPARES   => false,
            ];

            try {
                // Bước 3: Khởi tạo kết nối PDO và đồng bộ múi giờ phiên MySQL về +07:00
                self::$instance = new PDO($dsn, DB_USER, DB_PASS, $options);
                self::$instance->exec("SET time_zone = '+07:00'");
            } catch (PDOException $exception) {
                // Bước 4: Ghi lỗi chi tiết vào log máy chủ và trả thông báo chung an toàn cho Client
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

/**
 * Hàm tiện ích (Helper function) giúp gọi nhanh kết nối PDO ở các file API
 *
 * @return PDO Đối tượng kết nối PDO
 */
function getDB(): PDO
{
    return Database::getConnection();
}

