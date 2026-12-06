<?php
// api/prices.php

declare(strict_types=1);

require_once __DIR__ . '/../includes/db.php';
require_once __DIR__ . '/../includes/helpers.php';

requireMethod('GET');

try {
    $pdo = getDB();
    $stmt = $pdo->query("
        SELECT id, seat_type, time_slot, price, description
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

    sendJson(true, 'Tải bảng giá vé thành công.', [
        'price_rules' => $rules
    ]);
} catch (PDOException $pdoEx) {
    error_log('[CineGo Prices PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi cơ sở dữ liệu khi tải bảng giá vé.', [], 500);
} catch (Throwable $ex) {
    error_log('[CineGo Prices] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi khi tải bảng giá vé.', [], 500);
}
