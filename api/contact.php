<?php
// api/contact.php

declare(strict_types=1);

require_once __DIR__ . '/../includes/auth.php';

startSecureSession();
requireMethod('POST');

try {
    $input = getJsonInput();
    verifyCsrfToken($input);

    $currentUser = getCurrentUser();
    $userId = $currentUser ? (int)$currentUser['id'] : null;
    session_write_close();

    $fullName    = cleanInput($input['full_name'] ?? '');
    $contactInfo = cleanInput($input['contact_info'] ?? '');
    $message     = cleanInput($input['message'] ?? '');

    $errors = [];
    if (mb_strlen($fullName) < 2 || mb_strlen($fullName) > 100) {
        $errors['full_name'] = 'Họ và tên phải có độ dài từ 2 đến 100 ký tự.';
    }
    if (mb_strlen($contactInfo) < 5 || mb_strlen($contactInfo) > 150) {
        $errors['contact_info'] = 'Vui lòng nhập email hoặc số điện thoại liên hệ hợp lệ.';
    }
    if (mb_strlen($message) < 10 || mb_strlen($message) > 2000) {
        $errors['message'] = 'Nội dung góp ý cần có ít nhất 10 ký tự (tối đa 2000 ký tự).';
    }

    if (!empty($errors)) {
        sendJson(false, reset($errors), ['errors' => $errors], 422);
    }

    $pdo = getDB();
    $stmt = $pdo->prepare('
        INSERT INTO contact_messages (user_id, full_name, contact_info, message, status)
        VALUES (:user_id, :full_name, :contact_info, :message, :status)
    ');
    $stmt->execute([
        ':user_id'      => $userId,
        ':full_name'    => $fullName,
        ':contact_info' => $contactInfo,
        ':message'      => $message,
        ':status'       => 'new',
    ]);

    sendJson(true, 'Cảm ơn bạn đã gửi góp ý! CineGo Đà Nẵng đã ghi nhận và sẽ phản hồi sớm nhất.', [
        'id' => (int)$pdo->lastInsertId(),
    ], 201);
} catch (PDOException $pdoEx) {
    error_log('[CineGo Contact PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi cơ sở dữ liệu khi gửi góp ý. Vui lòng thử lại sau.', [], 500);
} catch (Throwable $ex) {
    error_log('[CineGo Contact] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi hệ thống khi gửi góp ý.', [], 500);
}
