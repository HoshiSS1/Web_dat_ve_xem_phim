<?php
// includes/auth.php

declare(strict_types=1);

require_once __DIR__ . '/db.php';
require_once __DIR__ . '/helpers.php';

// Khởi tạo session với cấu hình cookie bảo mật
function startSecureSession(): void
{
    if (session_status() === PHP_SESSION_NONE) {
        session_set_cookie_params([
            'lifetime' => 0,
            'path'     => '/',
            'secure'   => isset($_SERVER['HTTPS']) && $_SERVER['HTTPS'] === 'on',
            'httponly' => true,
            'samesite' => 'Lax',
        ]);

        ini_set('session.use_only_cookies', '1');
        ini_set('session.use_strict_mode', '1');

        session_start();
    }
}

// Lấy hoặc tạo mới CSRF token cho phiên hiện tại
function getCsrfToken(): string
{
    startSecureSession();

    if (empty($_SESSION['csrf_token'])) {
        $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    }

    return $_SESSION['csrf_token'];
}

// Kiểm tra CSRF token cho các request thay đổi dữ liệu
function verifyCsrfToken(array $inputData = []): void
{
    startSecureSession();

    $clientToken = $_SERVER['HTTP_X_CSRF_TOKEN'] ?? ($inputData['csrf_token'] ?? '');
    $sessionToken = $_SESSION['csrf_token'] ?? '';

    if ($sessionToken === '' || $clientToken === '' || !hash_equals($sessionToken, (string)$clientToken)) {
        sendJson(
            false,
            'Phiên làm việc vừa thay đổi nên thao tác chưa được gửi đi. Mời bạn tải lại trang (F5) rồi thực hiện lại.',
            ['code' => 'CSRF_INVALID'],
            403
        );
    }
}

// Lưu thông tin user vào session sau khi đăng nhập và tái tạo session ID
function loginUserSession(array $userRow): array
{
    startSecureSession();

    session_regenerate_id(true);
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32)); 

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

// Lấy thông tin user đang đăng nhập và kiểm tra trạng thái tài khoản trong CSDL
function getCurrentUser(): ?array
{
    startSecureSession();
    $sessionUser = $_SESSION['user'] ?? null;
    if ($sessionUser === null || empty($sessionUser['id'])) {
        return null;
    }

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

// Yêu cầu người dùng đã đăng nhập (trả 401/403 nếu chưa đăng nhập hoặc bị khóa)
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

// Yêu cầu quyền quản trị viên (role === 'admin')
function requireAdmin(): array
{
    $user = requireLogin();

    if ($user['role'] !== 'admin') {
        sendJson(
            false,
            'Truy cập bị từ chối! Chức năng này chỉ dành cho Quản trị viên của CineGo.',
            ['require_admin' => true],
            403
        );
    }

    return $user;
}

