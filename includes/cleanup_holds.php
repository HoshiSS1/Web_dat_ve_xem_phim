<?php
/**
 * ============================================================================
 * TÊN FILE: includes/cleanup_holds.php
 * MỤC ĐÍCH: Script dọn dẹp định kỳ (Periodic Cleanup Script) các ghế giữ tạm
 *           đã quá thời hạn 5 phút (expires_at <= NOW()) trong bảng seat_holds.
 * AI GỌI FILE NÀY:
 *   - Cách 1 (Định kỳ bằng Windows Task Scheduler / Cronjob):
 *     Chạy lệnh: C:\xampp\php\php.exe includes/cleanup_holds.php
 *   - Cách 2 (Gọi qua API): GET /api/seats.php?action=cleanup
 * ĐẦU VÀO: Không có.
 * ĐẦU RA: Số bản ghi giữ ghế hết hạn đã được xóa khỏi CSDL.
 * ============================================================================
 */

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

