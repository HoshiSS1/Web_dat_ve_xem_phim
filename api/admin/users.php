<?php
/**
 * ============================================================================
 * TÊN FILE: api/admin/users.php
 * MỤC ĐÍCH: API Quản lý người dùng dành riêng cho Quản trị viên (Admin):
 *           1. GET  ?action=list       : Danh sách người dùng kèm số vé, tìm kiếm
 *                                        theo tên/email/SĐT và phân trang.
 *           2. POST ?action=set_active : Khóa hoặc mở khóa tài khoản.
 *           3. POST ?action=set_role   : Đổi vai trò member <-> admin.
 * QUY TẮC BẢO VỆ Ở SERVER:
 *   - Admin không được tự khóa chính mình (HTTP 409).
 *   - Admin không được tự hạ quyền chính mình (HTTP 409).
 *   - Không bao giờ cho phép thao tác làm hệ thống không còn Admin nào đang hoạt động (HTTP 409).
 *   - Tuyệt đối không lộ cột password_hash trong bất kỳ phản hồi nào.
 * ============================================================================
 */

declare(strict_types=1);

require_once __DIR__ . '/../../includes/auth.php';

// Bắt buộc quyền Quản trị viên (chưa đăng nhập -> 401, Thành viên thường -> 403)
$currentAdmin = requireAdmin();
$currentAdminId = (int)$currentAdmin['id'];

$action = $_GET['action'] ?? 'list';

try {
    switch ($action) {
        case 'list':
            handleAdminListUsers();
            break;

        case 'set_active':
            handleAdminSetUserActive($currentAdminId);
            break;

        case 'set_role':
            handleAdminSetUserRole($currentAdminId);
            break;

        default:
            sendJson(false, 'Hành động (action) không hợp lệ trong api/admin/users.php.', [], 400);
    }
} catch (PDOException $pdoEx) {
    if (getDB()->inTransaction()) {
        getDB()->rollBack();
    }
    error_log('[CineGo Admin Users PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi cơ sở dữ liệu khi quản lý người dùng.', [], 500);
} catch (Throwable $ex) {
    if (getDB()->inTransaction()) {
        getDB()->rollBack();
    }
    error_log('[CineGo Admin Users] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi hệ thống khi quản lý người dùng.', [], 500);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 1: Lấy danh sách người dùng có tìm kiếm & phân trang
 * Endpoint: GET /api/admin/users.php?action=list&q=...&role=...&status=...&page=1
 * ----------------------------------------------------------------------------
 */
function handleAdminListUsers(): void
{
    requireMethod('GET');
    session_write_close();

    $keyword = cleanInput($_GET['q'] ?? '');
    $roleFilter = cleanInput($_GET['role'] ?? 'all');
    $statusFilter = cleanInput($_GET['status'] ?? 'all');
    $page = max(1, (int)($_GET['page'] ?? 1));
    $perPage = min(50, max(5, (int)($_GET['per_page'] ?? 10)));

    $conditions = [];
    $params = [];

    if ($keyword !== '') {
        $conditions[] = '(u.full_name LIKE :kw_name OR u.email LIKE :kw_email OR u.phone LIKE :kw_phone)';
        $likeVal = '%' . $keyword . '%';
        $params[':kw_name'] = $likeVal;
        $params[':kw_email'] = $likeVal;
        $params[':kw_phone'] = $likeVal;
    }

    if (in_array($roleFilter, ['member', 'admin'], true)) {
        $conditions[] = 'u.role = :role';
        $params[':role'] = $roleFilter;
    }

    if ($statusFilter === 'active') {
        $conditions[] = 'u.is_active = 1';
    } elseif ($statusFilter === 'locked') {
        $conditions[] = 'u.is_active = 0';
    }

    $whereSql = !empty($conditions) ? ('WHERE ' . implode(' AND ', $conditions)) : '';

    $pdo = getDB();

    // Đếm tổng số dòng phục vụ phân trang
    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM users u {$whereSql}");
    $countStmt->execute($params);
    $totalItems = (int)$countStmt->fetchColumn();

    $totalPages = max(1, (int)ceil($totalItems / $perPage));
    if ($page > $totalPages) {
        $page = $totalPages;
    }
    $offset = ($page - 1) * $perPage;

    // Đếm tổng số Admin đang hoạt động trên toàn hệ thống
    $activeAdminsCount = (int)$pdo->query("SELECT COUNT(*) FROM users WHERE role = 'admin' AND is_active = 1")->fetchColumn();

    // Chỉ truy vấn các cột cần thiết, TUYỆT ĐỐI KHÔNG lấy password_hash
    $listSql = "
        SELECT
            u.id,
            u.full_name,
            u.email,
            u.phone,
            u.role,
            u.is_active,
            u.created_at,
            COUNT(b.id) AS bookings_count
        FROM users u
        LEFT JOIN bookings b ON b.user_id = u.id
        {$whereSql}
        GROUP BY u.id, u.full_name, u.email, u.phone, u.role, u.is_active, u.created_at
        ORDER BY u.id ASC
        LIMIT :limit OFFSET :offset
    ";

    $listStmt = $pdo->prepare($listSql);
    foreach ($params as $key => $val) {
        $listStmt->bindValue($key, $val, PDO::PARAM_STR);
    }
    $listStmt->bindValue(':limit', $perPage, PDO::PARAM_INT);
    $listStmt->bindValue(':offset', $offset, PDO::PARAM_INT);
    $listStmt->execute();

    $rows = $listStmt->fetchAll();
    $users = [];
    foreach ($rows as $r) {
        $users[] = [
            'id'             => (int)$r['id'],
            'full_name'      => (string)$r['full_name'],
            'email'          => (string)$r['email'],
            'phone'          => (string)$r['phone'],
            'role'           => (string)$r['role'],
            'is_active'      => (int)$r['is_active'],
            'created_at'     => (string)$r['created_at'],
            'bookings_count' => (int)$r['bookings_count'],
        ];
    }

    sendJson(true, 'Tải danh sách người dùng thành công.', [
        'users'               => $users,
        'active_admins_count' => $activeAdminsCount,
        'pagination'          => [
            'page'        => $page,
            'per_page'    => $perPage,
            'total_items' => $totalItems,
            'total_pages' => $totalPages,
        ],
    ]);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 2: Khóa hoặc mở khóa tài khoản người dùng
 * Endpoint: POST /api/admin/users.php?action=set_active
 * Body JSON: {"user_id": 3, "is_active": 0}
 * ----------------------------------------------------------------------------
 */
function handleAdminSetUserActive(int $currentAdminId): void
{
    requireMethod('POST');

    $input = getJsonInput();
    verifyCsrfToken($input);
    session_write_close();

    $targetUserId = (int)($input['user_id'] ?? ($input['id'] ?? 0));
    $rawActive = $input['is_active'] ?? null;

    if ($targetUserId <= 0 || !in_array($rawActive, [0, 1, '0', '1', true, false], true)) {
        sendJson(false, 'Tham số tài khoản hoặc trạng thái kích hoạt không hợp lệ.', [], 422);
    }

    $newActive = ($rawActive === 1 || $rawActive === '1' || $rawActive === true) ? 1 : 0;

    // Quy tắc bảo vệ 1: Admin không được tự khóa chính mình
    if ($targetUserId === $currentAdminId && $newActive === 0) {
        sendJson(false, 'Bạn không thể tự khóa tài khoản Quản trị viên của chính mình.', [], 409);
    }

    $pdo = getDB();
    $pdo->beginTransaction();

    $targetStmt = $pdo->prepare('SELECT id, full_name, email, role, is_active FROM users WHERE id = :id LIMIT 1 FOR UPDATE');
    $targetStmt->execute([':id' => $targetUserId]);
    $targetUser = $targetStmt->fetch();

    if (!$targetUser) {
        $pdo->rollBack();
        sendJson(false, 'Không tìm thấy tài khoản người dùng yêu cầu.', [], 404);
    }

    // Quy tắc bảo vệ 2: Không được làm hệ thống không còn Admin nào đang hoạt động
    if ($targetUser['role'] === 'admin' && (int)$targetUser['is_active'] === 1 && $newActive === 0) {
        $adminStmt = $pdo->query("SELECT id FROM users WHERE role = 'admin' AND is_active = 1 FOR UPDATE");
        $activeAdminIds = $adminStmt->fetchAll(PDO::FETCH_COLUMN);
        if (count($activeAdminIds) <= 1) {
            $pdo->rollBack();
            sendJson(
                false,
                'Không thể khóa tài khoản này vì hệ thống phải luôn còn ít nhất 1 Quản trị viên đang hoạt động.',
                [],
                409
            );
        }
    }

    $updStmt = $pdo->prepare('UPDATE users SET is_active = :is_active WHERE id = :id');
    $updStmt->execute([
        ':is_active' => $newActive,
        ':id'        => $targetUserId,
    ]);

    $pdo->commit();

    $actionText = ($newActive === 1) ? 'mở khóa' : 'khóa';
    sendJson(true, sprintf('Đã %s tài khoản %s (%s).', $actionText, $targetUser['full_name'], $targetUser['email']), [
        'user_id'   => $targetUserId,
        'is_active' => $newActive,
    ]);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 3: Đổi vai trò người dùng (member <-> admin)
 * Endpoint: POST /api/admin/users.php?action=set_role
 * Body JSON: {"user_id": 3, "role": "admin"}
 * ----------------------------------------------------------------------------
 */
function handleAdminSetUserRole(int $currentAdminId): void
{
    requireMethod('POST');

    $input = getJsonInput();
    verifyCsrfToken($input);
    session_write_close();

    $targetUserId = (int)($input['user_id'] ?? ($input['id'] ?? 0));
    $newRole = cleanInput($input['role'] ?? '');

    if ($targetUserId <= 0 || !in_array($newRole, ['member', 'admin'], true)) {
        sendJson(false, 'Tham số tài khoản hoặc vai trò mới không hợp lệ (chỉ chấp nhận member hoặc admin).', [], 422);
    }

    // Quy tắc bảo vệ 1: Admin không được tự hạ quyền chính mình
    if ($targetUserId === $currentAdminId && $newRole !== 'admin') {
        sendJson(false, 'Bạn không thể tự hạ quyền Quản trị viên của chính mình.', [], 409);
    }

    $pdo = getDB();
    $pdo->beginTransaction();

    $targetStmt = $pdo->prepare('SELECT id, full_name, email, role, is_active FROM users WHERE id = :id LIMIT 1 FOR UPDATE');
    $targetStmt->execute([':id' => $targetUserId]);
    $targetUser = $targetStmt->fetch();

    if (!$targetUser) {
        $pdo->rollBack();
        sendJson(false, 'Không tìm thấy tài khoản người dùng yêu cầu.', [], 404);
    }

    // Quy tắc bảo vệ 2: Không được hạ quyền Admin đang hoạt động cuối cùng của hệ thống
    if ($targetUser['role'] === 'admin' && $newRole === 'member' && (int)$targetUser['is_active'] === 1) {
        $adminStmt = $pdo->query("SELECT id FROM users WHERE role = 'admin' AND is_active = 1 FOR UPDATE");
        $activeAdminIds = $adminStmt->fetchAll(PDO::FETCH_COLUMN);
        if (count($activeAdminIds) <= 1) {
            $pdo->rollBack();
            sendJson(
                false,
                'Không thể hạ quyền tài khoản này vì hệ thống phải luôn còn ít nhất 1 Quản trị viên đang hoạt động.',
                [],
                409
            );
        }
    }

    $updStmt = $pdo->prepare('UPDATE users SET role = :role WHERE id = :id');
    $updStmt->execute([
        ':role' => $newRole,
        ':id'   => $targetUserId,
    ]);

    $pdo->commit();

    $roleLabel = ($newRole === 'admin') ? 'Quản trị viên (Admin)' : 'Thành viên (Member)';
    sendJson(true, sprintf('Đã chuyển vai trò của %s (%s) sang %s.', $targetUser['full_name'], $targetUser['email'], $roleLabel), [
        'user_id' => $targetUserId,
        'role'    => $newRole,
    ]);
}
