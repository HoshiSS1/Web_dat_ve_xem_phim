<?php
/**
 * ============================================================================
 * TÊN FILE: includes/auth.php
 * MỤC ĐÍCH: Quản lý Phiên đăng nhập (Session), chống tấn công giả mạo yêu cầu
 *           (CSRF Token), và kiểm tra phân quyền ở phía Server (requireLogin,
 *           requireAdmin).
 * AI GỌI FILE NÀY: Được gọi bởi api/auth.php, api/seats.php, api/bookings.php
 *                  và toàn bộ các file trong api/admin/.
 * ĐẦU VÀO: Cookie PHPSESSID từ trình duyệt và Header X-CSRF-Token (hoặc csrf_token).
 * ĐẦU RA: Thông tin người dùng hiện tại hoặc chặn request bằng JSON 401/403.
 * ============================================================================
 */

declare(strict_types=1);

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/helpers.php';

/**
 * Khởi tạo Session an toàn với các cờ bảo mật Cookie.
 * Gọi hàm này ở đầu mọi file cần đọc/ghi Session.
 *
 * @return void
 */
function startSecureSession(): void
{
    if (session_status() === PHP_SESSION_NONE) {
        // Bước 1: Cấu hình Cookie của Session trước khi gọi session_start()
        // - httponly = true: Ngăn JavaScript (document.cookie) đọc trộm PHPSESSID khi bị lỗi XSS.
        // - samesite = 'Lax': Giảm thiểu nguy cơ gửi cookie trái phép từ trang web độc hại bên ngoài.
        session_set_cookie_params([
            'lifetime' => 0, // Cookie tồn tại đến khi đóng trình duyệt
            'path'     => '/',
            'secure'   => isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on',
            'httponly' => true,
            'samesite' => 'Lax',
        ]);

        // Bước 2: Chỉ chấp nhận Session ID từ Cookie, không nhận qua URL (?PHPSESSID=...)
        ini_set('session.use_only_cookies', '1');
        ini_set('session.use_strict_mode', '1');

        session_start();
    }
}

/**
 * Lấy hoặc khởi tạo mới CSRF Token cho phiên làm việc hiện tại.
 *
 * @return string Chuỗi CSRF Token 64 ký tự hex ngẫu nhiên
 */
function getCsrfToken(): string
{
    startSecureSession();

    // Bước 1: Nếu trong Session chưa có CSRF token thì tạo mới bằng hàm sinh số ngẫu nhiên mật mã học
    // Tại sao làm vậy: random_bytes(32) tạo ra 32 byte ngẫu nhiên không thể đoán trước,
    // đổi sang hệ thập lục phân (bin2hex) sẽ được chuỗi 64 ký tự duy nhất cho mỗi phiên.
    if (empty($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }

    return $_SESSION['csrf_token'];
}

/**
 * Kiểm tra tính hợp lệ của CSRF Token đối với mọi thao tác ghi dữ liệu (POST/PUT/DELETE).
 * Nếu token thiếu hoặc không khớp, trả về lỗi 403 Forbidden và dừng xử lý ngay lập tức.
 *
 * @param array $inputData Dữ liệu body đã đọc từ request (để tìm trường csrf_token nếu không gửi qua Header)
 * @return void
 */
function verifyCsrfToken(array $inputData = []): void
{
    startSecureSession();

    // Bước 1: Lấy CSRF token do Client gửi lên (Ưu tiên lấy trong HTTP Header X-CSRF-Token của Fetch API)
    $clientToken = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? ($inputData['csrf_token'] ?? '');
    $sessionToken = $_SESSION['csrf_token'] ?? '';

    // Bước 2: So sánh 2 chuỗi bằng hàm hash_equals() thay vì toán tử === thông thường
    // Tại sao làm vậy: hash_equals() so sánh chuỗi với thời gian hằng số (constant-time),
    // giúp chống lại kiểu tấn công đo thời gian phản hồi (Timing Attack).
    if ($sessionToken === '' || $clientToken === '' || !hash_equals($sessionToken, (string)$clientToken)) {
        sendJson(
            false,
            'Phiên làm việc vừa thay đổi nên thao tác chưa được gửi đi. Mời bạn tải lại trang (F5) rồi thực hiện lại.',
            ['code' => 'CSRF_INVALID'],
            403
        );
    }
}

/**
 * Lưu thông tin người dùng vào Session sau khi Đăng nhập hoặc Đăng ký thành công.
 * Đồng thời tái tạo Session ID mới để chống tấn công Session Fixation.
 *
 * @param array $userRow Dòng dữ liệu người dùng lấy từ bảng users
 * @return array Thông tin người dùng an toàn (đã loại bỏ password_hash)
 */
function loginUserSession(array $userRow): array
{
    startSecureSession();

    // ========================================================================
    // GIẢI THÍCH KỸ THUẬT QUAN TRỌNG: TẠI SAO DÙNG session_regenerate_id(true)?
    // ========================================================================
    // Bước 1: Trước khi người dùng đăng nhập, trình duyệt đã có sẵn 1 mã PHPSESSID.
    //         Nếu kẻ tấn công lừa nạn nhân dùng một mã PHPSESSID do kẻ tấn công biết trước
    //         (gọi là tấn công Session Fixation - Ấn định phiên), thì ngay khi nạn nhân
    //         đăng nhập thành công, kẻ tấn công cũng sẽ chiếm được quyền tài khoản đó.
    // Bước 2: Gọi session_regenerate_id(true) ngay lúc nâng quyền (từ Khách -> Thành viên/Admin)
    //         sẽ tạo ra một mã PHPSESSID hoàn toàn mới và XÓA NGAY file session cũ trên máy chủ
    //         (nhờ tham số true = delete_old_session). Kẻ tấn công cầm mã cũ sẽ bị vô hiệu hóa!
    session_regenerate_id(true);

    // Bước 3: Cấp lại CSRF token mới gắn liền với phiên đăng nhập mới
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));

    // Bước 4: Chỉ lưu các thông tin cần thiết vào Session, TUYỆT ĐỐI KHÔNG lưu password_hash
    $safeUser = [
        'id'        => (int)$userRow['id'],
        'full_name' => (string)$userRow['full_name'],
        'email'     => (string)$userRow['email'],
        'phone'     => (string)$userRow['phone'],
        'role'      => (string)$userRow['role'],
    ];

    $_SESSION['user'] = $safeUser;

    return $safeUser;
}

/**
 * Lấy thông tin người dùng hiện đang đăng nhập (hoặc trả về null nếu là Khách).
 *
 * @return array|null Mảng thông tin user hoặc null
 */
function getCurrentUser(): ?array
{
    startSecureSession();
    $sessionUser = $_SESSION['user'] ?? null;
    if ($sessionUser === null || empty($sessionUser['id'])) {
        return null;
    }

    // Kiểm tra nhẹ theo khóa chính để hủy phiên ngay cả ở các endpoint đọc trạng thái nếu tài khoản vừa bị khóa
    $pdo = getDB();
    $stmt = $pdo->prepare('SELECT id, full_name, email, phone, role, is_active FROM users WHERE id = :id LIMIT 1');
    $stmt->execute([':id' => (int)$sessionUser['id']]);
    $dbUser = $stmt->fetch();

    if (!$dbUser || (int)$dbUser['is_active'] !== 1) {
        unset($_SESSION['user']);
        $_SESSION['_account_locked_notice'] = true;
        return null;
    }

    $_SESSION['user'] = [
        'id'        => (int)$dbUser['id'],
        'full_name' => (string)$dbUser['full_name'],
        'email'     => (string)$dbUser['email'],
        'phone'     => (string)$dbUser['phone'],
        'role'      => (string)$dbUser['role'],
    ];

    return $_SESSION['user'];
}

/**
 * Bắt buộc người dùng phải đăng nhập (Dành cho Thành viên và Quản trị viên).
 * Nếu chưa đăng nhập -> Trả về lỗi 401 Unauthorized; nếu vừa bị khóa -> hủy phiên và trả về 403 Forbidden.
 *
 * @return array Thông tin người dùng đang đăng nhập
 */
function requireLogin(): array
{
    startSecureSession();
    $hadSessionUser = isset($_SESSION['user']['id']);
    $user = getCurrentUser();

    if ($user === null) {
        if ($hadSessionUser || !empty($_SESSION['_account_locked_notice'])) {
            unset($_SESSION['_account_locked_notice']);
            session_regenerate_id(true);
            sendJson(
                false,
                'Tài khoản của bạn đã bị khóa hoặc không còn tồn tại. Vui lòng liên hệ quản trị viên.',
                ['require_login' => true, 'account_locked' => true],
                403
            );
        }

        sendJson(
            false,
            'Phiên đăng nhập của bạn đã kết thúc. Mời bạn đăng nhập lại để tiếp tục.',
            ['require_login' => true],
            401
        );
    }

    return $user;
}

/**
 * Bắt buộc người dùng phải là Quản trị viên (role === 'admin') ở phía Server.
 * Dùng cho tất cả các API trong thư mục api/admin/ và trang quản trị.
 *
 * @return array Thông tin quản trị viên đang đăng nhập
 */
function requireAdmin(): array
{
    // Bước 1: Kiểm tra đã đăng nhập hợp lệ chưa
    $user = requireLogin();

    // Bước 2: Kiểm tra vai trò ở phía Server (Không bao giờ tin tưởng biến role từ Client gửi lên)
    if ($user['role'] !== 'admin') {
        sendJson(
            false,
            'Truy cập bị từ chối! Chức năng này chỉ dành cho Quản trị viên (Admin) của CineGo.',
            ['require_admin' => true],
            403
        );
    }

    return $user;
}

