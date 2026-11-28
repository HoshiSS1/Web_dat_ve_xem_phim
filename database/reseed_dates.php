<?php
/**
 * ============================================================================
 * TÊN FILE: database/reseed_dates.php
 * MỤC ĐÍCH: Công cụ dời (tịnh tiến) ngày của các suất chiếu mẫu chưa có vé bán
 *           về tuần hiện tại (CURDATE() .. +6 ngày) một cách an toàn:
 *           - Sử dụng khóa phân tán MySQL GET_LOCK('cinego_reseed_dates', 5)
 *             và Transaction để chống 2 tiến trình chạy trùng cùng lúc.
 *           - CHỈ dời các suất chiếu chưa có đơn đặt vé (bookings), tuyệt đối
 *             không làm lệch ngày giờ của các đơn vé đã bán trong lịch sử.
 * CÁCH CHẠY:
 *   - Qua CLI: C:\xampp\php\php.exe database/reseed_dates.php
 *   - Qua HTTP (chỉ Admin): POST /database/reseed_dates.php (kèm CSRF Token)
 * ============================================================================
 */

declare(strict_types=1);

require_once __DIR__ . '/../includes/auth.php';

if (PHP_SAPI !== 'cli') {
    requireMethod('POST');
    requireAdmin();
    verifyCsrfToken(getJsonInput());
    session_write_close();
}

try {
    $pdo = getDB();

    // Bước 1: Xin khóa mức ứng dụng trên MySQL để chống 2 request chạy đồng thời
    $lockStmt = $pdo->query("SELECT GET_LOCK('cinego_reseed_dates', 5)");
    $gotLock  = (int)$lockStmt->fetchColumn();
    if ($gotLock !== 1) {
        if (PHP_SAPI === 'cli') {
            fwrite(STDERR, "Đang có tiến trình khác cập nhật lịch chiếu. Vui lòng thử lại sau.\n");
            exit(1);
        }
        sendJson(false, 'Đang có tiến trình khác cập nhật lịch chiếu. Vui lòng thử lại sau.', [], 409);
    }

    $pdo->beginTransaction();

    // Bước 2: Xác định độ lệch ngày dựa trên mốc cuối của dải lịch 7 ngày (CURDATE() .. +6 ngày),
    // tránh lấy nhầm suất kiểm thử quá khứ (id = 1) làm lệch +1 ngày ngay sau khi import seed.sql
    $info = $pdo->query("
        SELECT
            COUNT(*) AS unbooked_count,
            DATEDIFF(DATE_ADD(CURDATE(), INTERVAL 6 DAY), DATE(MAX(st.start_time))) AS shift_days
        FROM showtimes st
        WHERE NOT EXISTS (
            SELECT 1 FROM bookings b WHERE b.showtime_id = st.id
        )
    ")->fetch();

    $unbookedCount = (int)($info['unbooked_count'] ?? 0);
    $shiftDays     = (int)($info['shift_days'] ?? 0);
    $updatedRows   = 0;
    $skippedRows   = 0;

    if ($unbookedCount > 0 && $shiftDays > 0) {
        $candidates = $pdo->query("
            SELECT st.id, st.room_id, st.start_time, st.end_time
            FROM showtimes st
            WHERE NOT EXISTS (
                SELECT 1 FROM bookings b WHERE b.showtime_id = st.id
            )
            FOR UPDATE
        ")->fetchAll();

        $overlapCheckStmt = $pdo->prepare("
            SELECT 1
            FROM showtimes other
            WHERE other.room_id = :room_id
              AND other.id != :id
              AND other.status = 'scheduled'
              AND EXISTS (SELECT 1 FROM bookings b WHERE b.showtime_id = other.id)
              AND other.start_time < :new_end
              AND other.end_time > :new_start
            LIMIT 1
        ");

        $updSingleStmt = $pdo->prepare("
            UPDATE showtimes
            SET start_time = :new_start,
                end_time   = :new_end
            WHERE id = :id
        ");

        foreach ($candidates as $cand) {
            $newStart = date('Y-m-d H:i:s', strtotime($cand['start_time'] . " +{$shiftDays} days"));
            $newEnd   = date('Y-m-d H:i:s', strtotime($cand['end_time'] . " +{$shiftDays} days"));

            $overlapCheckStmt->execute([
                ':room_id'   => (int)$cand['room_id'],
                ':id'        => (int)$cand['id'],
                ':new_end'   => $newEnd,
                ':new_start' => $newStart,
            ]);

            if ($overlapCheckStmt->fetchColumn()) {
                $skippedRows++;
                continue;
            }

            $updSingleStmt->execute([
                ':new_start' => $newStart,
                ':new_end'   => $newEnd,
                ':id'        => (int)$cand['id'],
            ]);
            $updatedRows++;
        }
    }

    $pdo->commit();
    $pdo->query("SELECT RELEASE_LOCK('cinego_reseed_dates')");

    $msg = $updatedRows > 0
        ? "Đã tịnh tiến {$updatedRows} suất chiếu chưa có vé bán thêm {$shiftDays} ngày về tuần hiện tại" . ($skippedRows > 0 ? " (bỏ qua {$skippedRows} suất trùng giờ với suất đã bán vé)." : ' (giữ nguyên các suất đã có vé).')
        : "Lịch suất chiếu hiện tại đã phủ đủ tuần mới nhất (không cần dời thêm).";

    if (PHP_SAPI === 'cli') {
        echo $msg . PHP_EOL;
        exit(0);
    }

    sendJson(true, $msg, [
        'updated_showtimes' => $updatedRows,
        'shift_days'        => $shiftDays,
    ]);
} catch (Throwable $ex) {
    if (isset($pdo)) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        try {
            $pdo->query("SELECT RELEASE_LOCK('cinego_reseed_dates')");
        } catch (Throwable) {}
    }
    error_log('[CineGo ReseedDates] ' . $ex->getMessage());
    if (PHP_SAPI === 'cli') {
        fwrite(STDERR, "Không thể cập nhật lịch chiếu mẫu.\n");
        exit(1);
    }
    sendJson(false, 'Không thể cập nhật lịch chiếu mẫu.', [], 500);
}
