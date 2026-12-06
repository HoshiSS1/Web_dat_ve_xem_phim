<?php

declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

require_once __DIR__ . '/../includes/db.php';

try {
    $pdo = getDB();
    $stmt = $pdo->prepare('
        SELECT COUNT(*)
        FROM INFORMATION_SCHEMA.COLUMNS
        WHERE TABLE_SCHEMA = :database_name
          AND TABLE_NAME = \'users\'
          AND COLUMN_NAME = \'avatar_url\'
    ');
    $stmt->execute([':database_name' => DB_NAME]);

    if ((int)$stmt->fetchColumn() > 0) {
        fwrite(STDOUT, "Column users.avatar_url đã tồn tại.\n");
        exit(0);
    }

    $pdo->exec("ALTER TABLE users ADD COLUMN avatar_url VARCHAR(255) DEFAULT NULL COMMENT 'Đường dẫn ảnh đại diện' AFTER phone");
    fwrite(STDOUT, "Đã thêm cột users.avatar_url.\n");
} catch (Throwable $ex) {
    fwrite(STDERR, 'Không thể cập nhật cấu trúc database: ' . $ex->getMessage() . "\n");
    exit(1);
}
