<?php
// api/admin/contacts.php

declare(strict_types=1);

require_once __DIR__ . '/../../includes/auth.php';

startSecureSession();
requireAdmin();

$action = $_GET['action'] ?? 'list';  

try {
    switch ($action) {
        case 'list':
            handleListContacts();
            break;

        case 'toggle_status':
            handleToggleContactStatus();
            break;

        case 'delete':
            handleDeleteContact();
            break;

        default:
            sendJson(false, 'Yêu cầu thao tác không hợp lệ.', [], 400);
    }
} catch (PDOException $pdoEx) {
    error_log('[CineGo Admin Contacts PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi cơ sở dữ liệu khi xử lý danh sách góp ý.', [], 500);
} catch (Throwable $ex) {
    error_log('[CineGo Admin Contacts] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi hệ thống khi xử lý góp ý.', [], 500);
}

function handleListContacts(): void
{
    requireMethod('GET');
    session_write_close();

    $statusFilter = cleanInput($_GET['status'] ?? 'all');
    $whereSql = '';
    $params = [];
    if (in_array($statusFilter, ['new', 'resolved'], true)) {
        $whereSql = 'WHERE c.status = :status';
        $params[':status'] = $statusFilter;
    }

    $pdo = getDB();
    $stmt = $pdo->prepare("
        SELECT
            c.id,
            c.user_id,
            c.full_name,
            c.contact_info,
            c.message,
            c.status,
            c.created_at,
            u.email AS member_email
        FROM contact_messages c
        LEFT JOIN users u ON u.id = c.user_id
        {$whereSql}
        ORDER BY FIELD(c.status, 'new', 'resolved'), c.created_at DESC, c.id DESC
        LIMIT 100
    ");
    $stmt->execute($params);
    $rows = $stmt->fetchAll();

    $newCount = (int)$pdo->query("SELECT COUNT(*) FROM contact_messages WHERE status = 'new'")->fetchColumn();
    $totalCount = (int)$pdo->query("SELECT COUNT(*) FROM contact_messages")->fetchColumn();

    $contacts = [];
    foreach ($rows as $row) {
        $contacts[] = [
            'id'           => (int)$row['id'],
            'user_id'      => $row['user_id'] !== null ? (int)$row['user_id'] : null,
            'full_name'    => (string)$row['full_name'],
            'contact_info' => (string)$row['contact_info'],
            'message'      => (string)$row['message'],
            'status'       => (string)$row['status'],
            'member_email' => $row['member_email'] !== null ? (string)$row['member_email'] : null,
            'created_at'   => date('d/m/Y H:i', strtotime((string)$row['created_at'])),
        ];
    }

    sendJson(true, 'Tải danh sách góp ý thành công.', [
        'contacts'    => $contacts,
        'new_count'   => $newCount,
        'total_count' => $totalCount,
    ]);
}

function handleToggleContactStatus(): void
{
    requireMethod('POST');
    $input = getJsonInput();
    verifyCsrfToken($input);
    session_write_close();

    $id = (int)($input['id'] ?? 0);
    if ($id <= 0) {
        sendJson(false, 'Mã góp ý không hợp lệ.', [], 400);
    }

    $pdo = getDB();
    $stmt = $pdo->prepare('SELECT id, status FROM contact_messages WHERE id = :id LIMIT 1');
    $stmt->execute([':id' => $id]);
    $row = $stmt->fetch();

    if (!$row) {
        sendJson(false, 'Không tìm thấy góp ý này.', [], 404);
    }

    $newStatus = ($row['status'] === 'resolved') ? 'new' : 'resolved';
    $upd = $pdo->prepare('UPDATE contact_messages SET status = :status WHERE id = :id');
    $upd->execute([':status' => $newStatus, ':id' => $id]);

    $msg = ($newStatus === 'resolved')
        ? "Đã đánh dấu góp ý #{$id} là đã xử lý."
        : "Đã chuyển góp ý #{$id} về trạng thái chưa xử lý.";

    sendJson(true, $msg, ['id' => $id, 'status' => $newStatus]);
}

function handleDeleteContact(): void
{
    requireMethod('POST');
    $input = getJsonInput();
    verifyCsrfToken($input);
    session_write_close();

    $id = (int)($input['id'] ?? 0);
    if ($id <= 0) {
        sendJson(false, 'Mã góp ý không hợp lệ.', [], 400);
    }

    $pdo = getDB();
    $del = $pdo->prepare('DELETE FROM contact_messages WHERE id = :id');
    $del->execute([':id' => $id]);

    if ($del->rowCount() === 0) {
        sendJson(false, 'Không tìm thấy góp ý cần xóa.', [], 404);
    }

    sendJson(true, "Đã xóa góp ý #{$id}.", ['id' => $id]);
}
