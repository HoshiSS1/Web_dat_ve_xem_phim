<?php
/**
 * ============================================================================
 * TÊN FILE: api/auth.php
 * MỤC ĐÍCH: Cung cấp các API Xác thực người dùng (Đăng ký, Đăng nhập, Đăng xuất,
 *           Lấy thông tin phiên hiện tại & cấp CSRF Token).
 * AI GỌI FILE NÀY: Giao diện public/login.html, thanh điều hướng ở các trang
 *                  public/*.html và admin/index.html thông qua Fetch API.
 * ĐẦU VÀO:
 *   - Tham số GET: ?action=me | register | login | logout
 *   - Dữ liệu JSON body (khi POST): full_name, email, phone, password,
 *     password_confirm + Header X-CSRF-Token.
 * ĐẦU RA: JSON chuẩn {"success": true/false, "message": "...", "data": {...}}
 * ============================================================================
 */

declare(strict_types=1);

require_once __DIR__ . '/../includes/auth.php';

// Khởi tạo session an toàn ngay từ đầu request
startSecureSession();

// Đọc tham số action từ URL (?action=...)
$action = $_GET['action'] ?? 'me';

try {
    switch ($action) {
        case 'me':
            handleGetCurrentUser();
            break;

        case 'register':
            handleRegister();
            break;

        case 'login':
            handleLogin();
            break;

        case 'logout':
            handleLogout();
            break;

        default:
            sendJson(false, 'Hành động (action) không hợp lệ trong api/auth.php.', [], 400);
    }
} catch (PDOException $pdoEx) {
    error_log('[CineGo Auth PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi hệ thống cơ sở dữ liệu khi xử lý xác thực.', [], 500);
} catch (Throwable $ex) {
    error_log('[CineGo Auth] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi không xác định trên máy chủ.', [], 500);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 1: Lấy thông tin người dùng đang đăng nhập & CSRF Token hiện tại
 * Endpoint: GET /api/auth.php?action=me
 * ----------------------------------------------------------------------------
 */
function handleGetCurrentUser(): void
{
    requireMethod('GET');

    $user = getCurrentUser();
    $csrfToken = getCsrfToken();
    session_write_close();

    sendJson(true, 'Lấy trạng thái phiên làm việc thành công.', [
        'user'       => $user, // Sẽ là null nếu chưa đăng nhập (Khách)
        'csrf_token' => $csrfToken,
    ]);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 2: Xử lý Đăng ký tài khoản Thành viên mới
 * Endpoint: POST /api/auth.php?action=register
 * ----------------------------------------------------------------------------
 */
function handleRegister(): void
{
    requireMethod('POST');

    // Bước 1: Đọc dữ liệu JSON từ client và kiểm tra CSRF Token
    $input = getJsonInput();
    verifyCsrfToken($input);

    // Bước 2: Lấy và làm sạch dữ liệu đầu vào
    $fullName        = cleanInput($input['full_name'] ?? '');
    $email           = strtolower(cleanInput($input['email'] ?? ''));
    $phoneRaw        = cleanInput($input['phone'] ?? '');
    $phone           = (string)preg_replace('/[\s.\-]+/', '', $phoneRaw);
    $password        = (string)($input['password'] ?? '');
    $passwordConfirm = (string)($input['password_confirm'] ?? '');

    // Bước 3: Kiểm tra dữ liệu đầu vào ở phía Server (Server-side Validation)
    // Tại sao làm vậy: Kiểm tra ở JavaScript (Client) có thể bị vượt qua dễ dàng
    // bằng Postman, cURL hoặc F12 DevTools. Do đó Server bắt buộc phải kiểm tra lại toàn bộ!
    $errors = [];

    if (mb_strlen($fullName) < 2 || mb_strlen($fullName) > 100) {
        $errors['full_name'] = 'Họ và tên phải có độ dài từ 2 đến 100 ký tự.';
    }

    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || mb_strlen($email) > 150) {
        $errors['email'] = 'Địa chỉ email không đúng định dạng (VD: tenban@gmail.com).';
    }

    // Kiểm tra số điện thoại Việt Nam (đúng 10 chữ số, bắt đầu bằng số 0)
    if (!preg_match('/^0[0-9]{9}$/', $phone)) {
        $errors['phone'] = 'Số điện thoại phải gồm đúng 10 chữ số (bắt đầu bằng số 0, VD: 0905123456).';
    }

    if (mb_strlen($password) < 6 || mb_strlen($password) > 72) {
        $errors['password'] = 'Mật khẩu phải có từ 6 đến 72 ký tự.';
    }

    if ($password !== $passwordConfirm) {
        $errors['password_confirm'] = 'Mật khẩu xác nhận không khớp với mật khẩu đã nhập.';
    }

    if (!empty($errors)) {
        // Trả về thông báo lỗi đầu tiên kèm danh sách chi tiết lỗi của từng ô input
        $firstError = reset($errors);
        sendJson(false, $firstError, ['errors' => $errors], 422);
    }

    // Bước 4: Kiểm tra xem địa chỉ email này đã tồn tại trong CSDL chưa (Dùng Prepared Statement)
    $pdo = getDB();
    $checkStmt = $pdo->prepare('SELECT id FROM users WHERE email = :email LIMIT 1');
    $checkStmt->execute([':email' => $email]);

    if ($checkStmt->fetch()) {
        sendJson(false, 'Địa chỉ email này đã được đăng ký. Vui lòng sử dụng email khác hoặc đăng nhập.', [
            'errors' => ['email' => 'Email này đã được sử dụng.']
        ], 409);
    }

    // ========================================================================
    // GIẢI THÍCH KỸ THUẬT: TẠI SAO DÙNG password_hash() MÀ KHÔNG DÙNG MD5/SHA1?
    // ========================================================================
    // Bước 5: Băm mật khẩu bằng password_hash($password, PASSWORD_DEFAULT)
    // - MD5 và SHA1 là hàm băm tốc độ rất nhanh và không có "muối" (salt), nên kẻ tấn công
    //   có thể dùng bảng tra cứu sẵn (Rainbow Table) hoặc GPU dò hàng tỷ mật khẩu/giây.
    // - password_hash() sử dụng thuật toán Bcrypt:
    //   (1) Tự động sinh một chuỗi muối ngẫu nhiên (Random Salt) dài 22 ký tự cho MỖI người dùng.
    //       Hai người đặt cùng mật khẩu "123456" sẽ ra 2 chuỗi hash hoàn toàn khác nhau!
    //   (2) Có hệ số chi phí tính toán (cost factor = 10) làm chậm quá trình băm một cách có chủ đích,
    //       khiến tấn công vét cạn (Brute-force) trở nên bất khả thi.
    $passwordHash = password_hash($password, PASSWORD_DEFAULT);

    // Bước 6: Lưu tài khoản mới vào bảng users với vai trò mặc định là 'member'
    $insertStmt = $pdo->prepare('
        INSERT INTO users (full_name, email, phone, password_hash, role, is_active)
        VALUES (:full_name, :email, :phone, :password_hash, :role, 1)
    ');
    $insertStmt->execute([
        ':full_name'     => $fullName,
        ':email'         => $email,
        ':phone'         => $phone,
        ':password_hash' => $passwordHash,
        ':role'          => 'member',
    ]);

    $newUserId = (int)$pdo->lastInsertId();

    // Bước 7: Tự động đăng nhập ngay cho thành viên vừa đăng ký (có gọi session_regenerate_id)
    $userRow = [
        'id'        => $newUserId,
        'full_name' => $fullName,
        'email'     => $email,
        'phone'     => $phone,
        'role'      => 'member',
    ];
    $safeUser = loginUserSession($userRow);

    sendJson(true, 'Đăng ký tài khoản CineGo thành công! Chào mừng ' . $fullName . '.', [
        'user'         => $safeUser,
        'csrf_token'   => getCsrfToken(),
        'redirect_url' => 'index.html'
    ], 201);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 3: Xử lý Đăng nhập
 * Endpoint: POST /api/auth.php?action=login
 * ----------------------------------------------------------------------------
 */
function handleLogin(): void
{
    requireMethod('POST');

    // Bước 1: Đọc dữ liệu đầu vào và kiểm tra CSRF Token
    $input = getJsonInput();
    verifyCsrfToken($input);

    $email    = strtolower(cleanInput($input['email'] ?? ''));
    $password = (string)($input['password'] ?? '');

    // Bước 2: Kiểm tra dữ liệu đầu vào cơ bản
    $errors = [];
    if (!filter_var($email, FILTER_VALIDATE_EMAIL)) {
        $errors['email'] = 'Vui lòng nhập địa chỉ email hợp lệ.';
    }
    if ($password === '') {
        $errors['password'] = 'Vui lòng nhập mật khẩu.';
    }
    if (!empty($errors)) {
        sendJson(false, reset($errors), ['errors' => $errors], 422);
    }

    // Bước 3: Tìm người dùng theo email bằng Prepared Statement (Chống SQL Injection)
    $pdo = getDB();
    $stmt = $pdo->prepare('
        SELECT id, full_name, email, phone, password_hash, role, is_active
        FROM users
        WHERE email = :email
        LIMIT 1
    ');
    $stmt->execute([':email' => $email]);
    $userRow = $stmt->fetch();

    // Bước 4: Kiểm tra mật khẩu bằng hàm password_verify()
    // Tại sao làm vậy: Vì password_hash() tạo ra chuỗi chứa cả thuật toán, cost và salt ngẫu nhiên,
    // nên ta không thể tự băm lại rồi so sánh ==, mà phải dùng password_verify($password, $hash)
    // để PHP tự tách salt từ $hash ra kiểm tra.
    // LƯU Ý BẢO MẬT: Trả về chung 1 thông báo "Email hoặc mật khẩu không chính xác" để kẻ tấn công
    // không dò được email nào có tồn tại hay không (Chống User Enumeration).
    if (!$userRow || !password_verify($password, (string)$userRow['password_hash'])) {
        sendJson(false, 'Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.', [], 401);
    }

    // Bước 5: Kiểm tra xem tài khoản có đang hoạt động không
    if ((int)$userRow['is_active'] !== 1) {
        sendJson(false, 'Tài khoản của bạn hiện đang bị khóa. Vui lòng liên hệ rạp CineGo.', [], 403);
    }

    // Bước 6: Thiết lập Session đăng nhập (Bên trong hàm này có gọi session_regenerate_id(true))
    $safeUser = loginUserSession($userRow);

    // Bước 7: Điều hướng thông minh tùy theo vai trò (Admin vào trang quản trị, Member về trang chủ)
    $redirectUrl = ($safeUser['role'] === 'admin') ? '../admin/index.html' : 'index.html';

    sendJson(true, 'Đăng nhập thành công! Xin chào ' . $safeUser['full_name'] . '.', [
        'user'         => $safeUser,
        'csrf_token'   => getCsrfToken(),
        'redirect_url' => $redirectUrl
    ]);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 4: Xử lý Đăng xuất
 * Endpoint: POST /api/auth.php?action=logout
 * ----------------------------------------------------------------------------
 */
function handleLogout(): void
{
    requireMethod('POST');

    // Bước 1: Kiểm tra CSRF Token để ngăn kẻ xấu gắn thẻ <img> hoặc form ẩn ép người dùng đăng xuất
    $input = getJsonInput();
    verifyCsrfToken($input);

    // Bước 2: Xóa toàn bộ biến trong mảng $_SESSION
    $_SESSION = [];

    // Bước 3: Xóa Cookie PHPSESSID trên trình duyệt của người dùng
    if (ini_get('session.use_cookies')) {
        $params = session_get_cookie_params();
        setcookie(
            session_name(),
            '',
            time() - 42000,
            $params['path'],
            $params['domain'],
            (bool)$params['secure'],
            (bool)$params['httponly']
        );
    }

    // Bước 4: Hủy hoàn toàn Session trên máy chủ
    session_destroy();

    // Bước 5: Khởi tạo một phiên Khách mới và cấp CSRF token mới để người dùng có thể đăng nhập lại ngay
    startSecureSession();
    $newCsrfToken = getCsrfToken();

    sendJson(true, 'Đã đăng xuất khỏi hệ thống CineGo thành công.', [
        'user'       => null,
        'csrf_token' => $newCsrfToken
    ]);
}

