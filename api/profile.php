<?php
// api/profile.php

declare(strict_types=1);

require_once __DIR__ . '/../includes/auth.php';

startSecureSession();

// Bắt buộc đã đăng nhập và tài khoản còn hoạt động
$currentUser = requireLogin();
$currentUserId = (int)$currentUser['id'];

$action = $_GET['action'] ?? 'get';

try {
    switch ($action) {
        case 'get':
            handleGetProfile($currentUserId);
            break;

        case 'update':
            handleUpdateProfile($currentUserId);
            break;

        case 'upload_avatar':
            handleUploadAvatar($currentUserId);
            break;

        case 'change_password':
            handleChangePassword($currentUserId);
            break;

        default:
            sendJson(false, 'Yêu cầu thao tác không hợp lệ. Vui lòng tải lại trang và thử lại.', [], 400);
    }
} catch (PDOException $pdoEx) {
    error_log('[CineGo Profile PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi cơ sở dữ liệu khi xử lý hồ sơ cá nhân.', [], 500);
} catch (Throwable $ex) {
    error_log('[CineGo Profile] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi hệ thống khi xử lý hồ sơ cá nhân.', [], 500);
}

/**
 * Truy vấn thông tin hồ sơ an toàn (không chứa password_hash) kèm số vé đã đặt.
 */
function fetchSafeUserProfile(PDO $pdo, int $userId): ?array
{
    $stmt = $pdo->prepare("
        SELECT
            u.id,
            u.full_name,
            u.email,
            u.phone,
            u.avatar_url,
            u.role,
            u.created_at,
            (SELECT COUNT(*) FROM bookings b WHERE b.user_id = u.id) AS total_bookings,
            (SELECT COUNT(*) FROM bookings b WHERE b.user_id = u.id AND b.status = 'paid') AS paid_bookings
        FROM users u
        WHERE u.id = :id
        LIMIT 1
    ");
    $stmt->execute([':id' => $userId]);
    $row = $stmt->fetch();

    if (!$row) {
        return null;
    }

    return [
        'id'             => (int)$row['id'],
        'full_name'      => (string)$row['full_name'],
        'email'          => (string)$row['email'],
        'phone'          => (string)$row['phone'],
        'avatar_url'     => $row['avatar_url'] !== null ? (string)$row['avatar_url'] : null,
        'role'           => (string)$row['role'],
        'created_at'     => (string)$row['created_at'],
        'total_bookings' => (int)$row['total_bookings'],
        'paid_bookings'  => (int)$row['paid_bookings'],
    ];
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 1: Lấy thông tin hồ sơ của chính tài khoản đang đăng nhập
 * Endpoint: GET /api/profile.php?action=get
 * ----------------------------------------------------------------------------
 */
function handleGetProfile(int $userId): void
{
    requireMethod('GET');
    session_write_close();

    $pdo = getDB();
    $profile = fetchSafeUserProfile($pdo, $userId);

    if ($profile === null) {
        sendJson(false, 'Không tìm thấy thông tin tài khoản.', [], 404);
    }

    sendJson(true, 'Tải thông tin hồ sơ thành công.', [
        'profile' => $profile,
    ]);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 2: Cập nhật họ tên và số điện thoại (Không cho đổi email và role)
 * Endpoint: POST /api/profile.php?action=update
 * ----------------------------------------------------------------------------
 */
function handleUpdateProfile(int $userId): void
{
    requireMethod('POST');

    $input = getJsonInput();
    verifyCsrfToken($input);

    // Chỉ đọc full_name và phone; mọi trường id, user_id, email, role từ Client đều bị bỏ qua
    $fullName = cleanInput($input['full_name'] ?? '');
    $phoneRaw = cleanInput($input['phone'] ?? '');
    $phone    = (string)preg_replace('/[\s.\-]+/', '', $phoneRaw);

    $errors = [];

    if (mb_strlen($fullName) < 2 || mb_strlen($fullName) > 100) {
        $errors['full_name'] = 'Họ và tên phải có độ dài từ 2 đến 100 ký tự.';
    }

    if (!preg_match('/^0[0-9]{9}$/', $phone)) {
        $errors['phone'] = 'Số điện thoại phải gồm đúng 10 chữ số (bắt đầu bằng số 0, VD: 0905123456).';
    }

    if (!empty($errors)) {
        $firstError = reset($errors);
        sendJson(false, $firstError, ['errors' => $errors], 422);
    }

    $pdo = getDB();
    $updateStmt = $pdo->prepare('
        UPDATE users
        SET full_name = :full_name,
            phone = :phone
        WHERE id = :id
    ');
    $updateStmt->execute([
        ':full_name' => $fullName,
        ':phone'     => $phone,
        ':id'        => $userId,
    ]);

    // Đồng bộ lại Session hiện tại
    $_SESSION['user']['full_name'] = $fullName;
    $_SESSION['user']['phone']     = $phone;
    session_write_close();

    $updatedProfile = fetchSafeUserProfile($pdo, $userId);

    sendJson(true, 'Đã lưu thay đổi thông tin hồ sơ cá nhân.', [
        'profile' => $updatedProfile,
    ]);
}

/** Upload one safe raster avatar (JPG, PNG or WebP), up to 2 MB. */
function handleUploadAvatar(int $userId): void
{
    requireMethod('POST');
    verifyCsrfToken($_POST);

    $file = $_FILES['avatar'] ?? null;
    if (!is_array($file) || (int)($file['error'] ?? UPLOAD_ERR_NO_FILE) === UPLOAD_ERR_NO_FILE) {
        sendJson(false, 'Vui lòng chọn ảnh đại diện.', [], 400);
    }

    $uploadError = (int)($file['error'] ?? UPLOAD_ERR_NO_FILE);
    if ($uploadError !== UPLOAD_ERR_OK) {
        $status = in_array($uploadError, [UPLOAD_ERR_INI_SIZE, UPLOAD_ERR_FORM_SIZE], true) ? 413 : 400;
        sendJson(false, $status === 413 ? 'Ảnh vượt quá dung lượng cho phép 2 MB.' : 'Không thể nhận ảnh. Vui lòng chọn lại.', [], $status);
    }

    $maxBytes = 2 * 1024 * 1024;
    $tmpPath = (string)($file['tmp_name'] ?? '');
    if ($tmpPath === '' || !is_uploaded_file($tmpPath) || (int)($file['size'] ?? 0) > $maxBytes) {
        sendJson(false, 'Ảnh phải có dung lượng tối đa 2 MB.', [], 413);
    }

    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $mime = $finfo->file($tmpPath);
    $imageInfo = @getimagesize($tmpPath);
    $extensions = [
        'image/jpeg' => 'jpg',
        'image/png'  => 'png',
        'image/webp' => 'webp',
    ];
    if (!isset($extensions[$mime]) || $imageInfo === false || ($imageInfo['mime'] ?? '') !== $mime) {
        sendJson(false, 'Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.', [], 422);
    }
    if ((int)$imageInfo[0] > 6000 || (int)$imageInfo[1] > 6000) {
        sendJson(false, 'Kích thước ảnh tối đa là 6000 × 6000 pixel.', [], 422);
    }

    $uploadDir = __DIR__ . '/../public/assets/img/avatars';
    if (!is_dir($uploadDir) && !mkdir($uploadDir, 0755, true) && !is_dir($uploadDir)) {
        sendJson(false, 'Không thể tạo thư mục lưu ảnh đại diện.', [], 500);
    }

    $fileName = $userId . '_' . bin2hex(random_bytes(12)) . '.' . $extensions[$mime];
    $destination = $uploadDir . DIRECTORY_SEPARATOR . $fileName;
    if (!move_uploaded_file($tmpPath, $destination)) {
        sendJson(false, 'Không thể lưu ảnh đại diện. Vui lòng thử lại.', [], 500);
    }

    $avatarUrl = 'assets/img/avatars/' . $fileName;

    try {
        $pdo = getDB();
        $oldStmt = $pdo->prepare('SELECT avatar_url FROM users WHERE id = :id LIMIT 1');
        $oldStmt->execute([':id' => $userId]);
        $oldAvatarUrl = $oldStmt->fetchColumn();
        $updateStmt = $pdo->prepare('UPDATE users SET avatar_url = :avatar_url WHERE id = :id');
        $updateStmt->execute([':avatar_url' => $avatarUrl, ':id' => $userId]);
    } catch (Throwable $ex) {
        @unlink($destination);
        throw $ex;
    }

    if (is_string($oldAvatarUrl) && str_starts_with($oldAvatarUrl, 'assets/img/avatars/')) {
        $oldFileName = basename($oldAvatarUrl);
        if ($oldFileName !== $fileName) {
            $oldPath = $uploadDir . DIRECTORY_SEPARATOR . $oldFileName;
            if (is_file($oldPath)) {
                @unlink($oldPath);
            }
        }
    }

    $_SESSION['user']['avatar_url'] = $avatarUrl;
    session_write_close();

    $profile = fetchSafeUserProfile($pdo, $userId);
    sendJson(true, 'Đã cập nhật ảnh đại diện.', ['profile' => $profile]);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 3: Đổi mật khẩu (xác minh mật khẩu cũ, băm mật khẩu mới, tái tạo Session ID)
 * Endpoint: POST /api/profile.php?action=change_password
 * ----------------------------------------------------------------------------
 */
function handleChangePassword(int $userId): void
{
    requireMethod('POST');

    $input = getJsonInput();
    verifyCsrfToken($input);

    // Chống dò mật khẩu hiện tại trong phiên: sai quá 5 lần liên tiếp tạm chờ 60 giây
    $lockUntil = (int)($_SESSION['pwd_change_lock_until'] ?? 0);
    if ($lockUntil > time()) {
        $waitSec = $lockUntil - time();
        sendJson(
            false,
            "Bạn đã nhập sai mật khẩu hiện tại nhiều lần. Vui lòng thử lại sau {$waitSec} giây.",
            [],
            429
        );
    }

    $currentPassword = (string)($input['current_password'] ?? '');
    $newPassword     = (string)($input['new_password'] ?? '');
    $hasConfirmField = array_key_exists('confirm_password', $input);
    $confirmPassword = $hasConfirmField ? (string)$input['confirm_password'] : $newPassword;

    $errors = [];

    if ($currentPassword === '') {
        $errors['current_password'] = 'Vui lòng nhập mật khẩu hiện tại.';
    }

    if (mb_strlen($newPassword) < 6 || mb_strlen($newPassword) > 72) {
        $errors['new_password'] = 'Mật khẩu mới phải có độ dài từ 6 đến 72 ký tự.';
    }

    if ($hasConfirmField && $newPassword !== $confirmPassword) {
        $errors['confirm_password'] = 'Mật khẩu mới nhập lại không khớp.';
    }

    if (!empty($errors)) {
        $firstError = reset($errors);
        sendJson(false, $firstError, ['errors' => $errors], 422);
    }

    $pdo = getDB();
    $stmt = $pdo->prepare('SELECT password_hash FROM users WHERE id = :id LIMIT 1');
    $stmt->execute([':id' => $userId]);
    $row = $stmt->fetch();

    if (!$row || !password_verify($currentPassword, (string)$row['password_hash'])) {
        $fails = (int)($_SESSION['pwd_change_fails'] ?? 0) + 1;
        $_SESSION['pwd_change_fails'] = $fails;
        if ($fails >= 5) {
            $_SESSION['pwd_change_lock_until'] = time() + 60;
            $_SESSION['pwd_change_fails'] = 0;
        }
        session_write_close();

        sendJson(
            false,
            'Mật khẩu hiện tại không chính xác. Vui lòng kiểm tra lại.',
            ['errors' => ['current_password' => 'Mật khẩu hiện tại không chính xác.']],
            400
        );
    }

    // Mật khẩu mới bắt buộc phải khác mật khẩu hiện tại
    if ($newPassword === $currentPassword || password_verify($newPassword, (string)$row['password_hash'])) {
        sendJson(
            false,
            'Mật khẩu mới phải khác mật khẩu hiện tại.',
            ['errors' => ['new_password' => 'Mật khẩu mới phải khác mật khẩu đang dùng.']],
            422
        );
    }

    $newPasswordHash = password_hash($newPassword, PASSWORD_DEFAULT);

    $updStmt = $pdo->prepare('
        UPDATE users
        SET password_hash = :password_hash
        WHERE id = :id
    ');
    $updStmt->execute([
        ':password_hash' => $newPasswordHash,
        ':id'            => $userId,
    ]);

    // Xóa bộ đếm sai và tái tạo Session ID mới để vô hiệu hóa phiên cũ nếu từng bị lộ
    unset($_SESSION['pwd_change_fails'], $_SESSION['pwd_change_lock_until']);
    session_regenerate_id(true);
    $_SESSION['csrf_token'] = bin2hex(random_bytes(32));
    $newCsrfToken = $_SESSION['csrf_token'];
    session_write_close();

    sendJson(true, 'Đổi mật khẩu thành công. Mật khẩu mới đã có hiệu lực.', [
        'csrf_token' => $newCsrfToken,
    ]);
}
