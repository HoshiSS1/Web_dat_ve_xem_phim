<?php
// api/auth.php

declare(strict_types=1);

require_once __DIR__ . '/../includes/auth.php';

startSecureSession();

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
            sendJson(false, 'Yêu cầu thao tác không hợp lệ. Vui lòng tải lại trang và thử lại.', [], 400);
    }
} catch (PDOException $pdoEx) {
    error_log('[CineGo Auth PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi hệ thống cơ sở dữ liệu khi xử lý xác thực.', [], 500);
} catch (Throwable $ex) {
    error_log('[CineGo Auth] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi không xác định trên máy chủ.', [], 500);
}

// Lấy thông tin user đang đăng nhập và CSRF token
function handleGetCurrentUser(): void
{
    requireMethod('GET');

    $user = getCurrentUser();
    $csrfToken = getCsrfToken();
    session_write_close();

    sendJson(true, 'Lấy trạng thái phiên làm việc thành công.', [
        'user'       => $user,
        'csrf_token' => $csrfToken,
    ]);
}

// Xử lý đăng ký tài khoản thành viên mới
function handleRegister(): void
{
    requireMethod('POST');

    $input = getJsonInput();
    verifyCsrfToken($input);

    $fullName        = cleanInput($input['full_name'] ?? '');
    $email           = strtolower(cleanInput($input['email'] ?? ''));
    $phoneRaw        = cleanInput($input['phone'] ?? '');
    $phone           = (string)preg_replace('/[\s.\-]+/', '', $phoneRaw);
    $password        = (string)($input['password'] ?? '');
    $passwordConfirm = (string)($input['password_confirm'] ?? '');

    // Kiểm tra hợp lệ dữ liệu đầu vào
    $errors = [];

    if (mb_strlen($fullName) < 2 || mb_strlen($fullName) > 100) {
        $errors['full_name'] = 'Họ và tên phải có độ dài từ 2 đến 100 ký tự.';
    }

    if (!filter_var($email, FILTER_VALIDATE_EMAIL) || mb_strlen($email) > 150) {
        $errors['email'] = 'Địa chỉ email không đúng định dạng (VD: tenban@gmail.com).';
    }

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
        $firstError = reset($errors);
        sendJson(false, $firstError, ['errors' => $errors], 422);
    }

    // Kiểm tra email trùng lặp
    $pdo = getDB();
    $checkStmt = $pdo->prepare('SELECT id FROM users WHERE email = :email LIMIT 1');
    $checkStmt->execute([':email' => $email]);

    if ($checkStmt->fetch()) {
        sendJson(false, 'Địa chỉ email này đã được đăng ký. Vui lòng sử dụng email khác hoặc đăng nhập.', [
            'errors' => ['email' => 'Email này đã được sử dụng.']
        ], 409);
    }

    // Băm mật khẩu và tạo tài khoản mới
    $passwordHash = password_hash($password, PASSWORD_DEFAULT);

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

    // Đăng nhập ngay sau khi đăng ký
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

// Xử lý đăng nhập
function handleLogin(): void
{
    requireMethod('POST');

    $input = getJsonInput();
    verifyCsrfToken($input);

    $email    = strtolower(cleanInput($input['email'] ?? ''));
    $password = (string)($input['password'] ?? '');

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

    // Tra cứu tài khoản theo email và xác thực mật khẩu
    $pdo = getDB();
    $stmt = $pdo->prepare('
        SELECT id, full_name, email, phone, password_hash, role, is_active
        FROM users
        WHERE email = :email
        LIMIT 1
    ');
    $stmt->execute([':email' => $email]);
    $userRow = $stmt->fetch();

    if (!$userRow || !password_verify($password, (string)$userRow['password_hash'])) {
        sendJson(false, 'Email hoặc mật khẩu không chính xác. Vui lòng kiểm tra lại.', [], 401);
    }

    if ((int)$userRow['is_active'] !== 1) {
        sendJson(false, 'Tài khoản của bạn hiện đang tạm khóa. Vui lòng liên hệ quản trị viên hệ thống.', [], 403);
    }

    $safeUser = loginUserSession($userRow);
    $redirectUrl = ($safeUser['role'] === 'admin') ? '../admin/index.html' : 'index.html';

    sendJson(true, 'Đăng nhập thành công! Xin chào ' . $safeUser['full_name'] . '.', [
        'user'         => $safeUser,
        'csrf_token'   => getCsrfToken(),
        'redirect_url' => $redirectUrl
    ]);
}

// Xử lý đăng xuất và hủy phiên làm việc
function handleLogout(): void
{
    requireMethod('POST');

    $input = getJsonInput();
    verifyCsrfToken($input);

    $_SESSION = [];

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

    session_destroy();

    // Tạo lại phiên khách và cấp CSRF token mới
    startSecureSession();
    $newCsrfToken = getCsrfToken();

    sendJson(true, 'Đã đăng xuất khỏi hệ thống CineGo thành công.', [
        'user'       => null,
        'csrf_token' => $newCsrfToken
    ]);
}

