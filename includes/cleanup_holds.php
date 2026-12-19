<?php
// includes/cleanup_holds.php

declare(strict_types=1);

require_once __DIR__ . '/seat_service.php';

// Nếu file này được chạy trực tiếp từ dòng lệnh (CLI)
if (realpath(__FILE__) === realpath($_SERVER['SCRIPT_FILENAME'] ?? '')) { 
    if (PHP_SAPI !== 'cli') {
        sendJson(false, 'Script này chỉ được phép chạy qua dòng lệnh (CLI). Để gọi qua HTTP, vui lòng dùng POST /api/seats.php?action=cleanup với quyền Admin.', [], 403);
    }

    try {
        $pdo = getDB();
        $deletedCount = cleanupExpiredSeatHolds($pdo);
        $timestamp = date('Y-m-d H:i:s');

        echo "[{$timestamp}] CineGo Cleanup: Đã giải phóng {$deletedCount} ghế giữ tạm quá hạn 5 phút." . PHP_EOL;
        exit(0);
    } catch (Throwable $ex) {
        error_log('[CineGo Cleanup CLI] ' . $ex->getMessage());
        fwrite(STDERR, 'Lỗi khi dọn dẹp ghế giữ tạm.' . PHP_EOL);
        exit(1);
    }
}

