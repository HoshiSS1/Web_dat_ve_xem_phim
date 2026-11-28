<?php
/**
 * ============================================================================
 * TÊN FILE: api/admin/prices.php
 * MỤC ĐÍCH: API Quản trị Bảng giá vé (price_rules) theo 3 Loại ghế
 *           (standard, vip, couple) và 4 Khung giờ (morning, afternoon,
 *           evening, weekend).
 * AI GỌI FILE NÀY: Giao diện quản trị admin/index.html (admin/admin.js).
 * ĐẦU VÀO: GET ?action=list | POST ?action=update (Mảng rules hoặc từng id).
 * ĐẦU RA: JSON chuẩn.
 * ============================================================================
 */

declare(strict_types=1);

require_once __DIR__ . '/../../includes/auth.php';

// Kiểm tra quyền Admin ở phía Server
requireAdmin();

$action = $_GET['action'] ?? 'list';

try {
    switch ($action) {
        case 'list':
            handleAdminListPrices();
            break;

        case 'update':
            handleAdminUpdatePrices();
            break;

        default:
            sendJson(false, 'Hành động (action) không hợp lệ trong api/admin/prices.php.', [], 400);
    }
} catch (PDOException $pdoEx) {
    if (getDB()->inTransaction()) {
        getDB()->rollBack();
    }
    error_log('[CineGo Admin Prices PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi cơ sở dữ liệu khi cập nhật bảng giá.', [], 500);
} catch (Throwable $ex) {
    error_log('[CineGo Admin Prices] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi hệ thống khi xử lý bảng giá.', [], 500);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 1: Lấy toàn bộ 12 quy tắc giá vé trong bảng price_rules
 * Endpoint: GET /api/admin/prices.php?action=list
 * ----------------------------------------------------------------------------
 */
function handleAdminListPrices(): void
{
    requireMethod('GET');
    $pdo = getDB();

    $stmt = $pdo->query("
        SELECT id, seat_type, time_slot, price, description, updated_at
        FROM price_rules
        ORDER BY
            FIELD(seat_type, 'standard', 'vip', 'couple'),
            FIELD(time_slot, 'morning', 'afternoon', 'evening', 'weekend')
    ");
    $rules = $stmt->fetchAll();

    foreach ($rules as &$r) {
        $r['id']    = (int)$r['id'];
        $r['price'] = (float)$r['price'];
    }
    unset($r);

    sendJson(true, 'Tải bảng cấu hình giá vé thành công.', [
        'price_rules' => $rules
    ]);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 2: Cập nhật bảng giá vé trong 1 Transaction
 * Endpoint: POST /api/admin/prices.php?action=update
 * Body JSON: {"rules": [{"id": 1, "price": 55000}, ...]}
 * ----------------------------------------------------------------------------
 */
function handleAdminUpdatePrices(): void
{
    requireMethod('POST');

    $input = getJsonInput();
    verifyCsrfToken($input);

    $rules = $input['rules'] ?? [];
    if (!is_array($rules) || empty($rules)) {
        sendJson(false, 'Dữ liệu bảng giá gửi lên không hợp lệ.', [], 422);
    }

    $pdo = getDB();
    $pdo->beginTransaction();

    $updateStmt = $pdo->prepare("
        UPDATE price_rules
        SET price = :price
        WHERE id = :id
    ");

    foreach ($rules as $item) {
        $ruleId = (int)($item['id'] ?? 0);
        $price  = (float)($item['price'] ?? 0);

        if ($ruleId <= 0 || $price < 10000 || $price > 2000000) {
            $pdo->rollBack();
            sendJson(false, 'Mức giá vé phải nằm trong khoảng từ 10.000đ đến 2.000.000đ.', [], 422);
        }

        $updateStmt->execute([
            ':price' => $price,
            ':id'    => $ruleId,
        ]);
    }

    $pdo->commit();

    sendJson(true, 'Đã lưu cập nhật bảng giá vé CineGo thành công!');
}

