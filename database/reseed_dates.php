<?php
// database/reseed_dates.php

declare(strict_types=1);

require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/schedule_service.php';

if (PHP_SAPI !== 'cli') {
    requireMethod('POST');
    requireAdmin();
    verifyCsrfToken(getJsonInput());
    session_write_close();
}

$lockAcquired = false;
try {
    $pdo = getDB();

    $lockStmt = $pdo->query("SELECT GET_LOCK('cinego_schedule_topup', 5)");
    $gotLock  = (int)$lockStmt->fetchColumn();
    if ($gotLock !== 1) {
        if (PHP_SAPI === 'cli') {
            fwrite(STDERR, "Đang có tiến trình khác cập nhật lịch chiếu. Vui lòng thử lại sau.\n");
            exit(1);
        }
        sendJson(false, 'Đang có tiến trình khác cập nhật lịch chiếu. Vui lòng thử lại sau.', [], 409);
    }
    $lockAcquired = true;

    $result = ensureUpcomingShowtimes($pdo, 7, true);

    if ($result['empty_catalog']) {
        $emptyMsg = 'Chưa có phim đang chiếu hoặc phòng chiếu hoạt động để xếp lịch.';
        if (PHP_SAPI === 'cli') {
            echo $emptyMsg . PHP_EOL;
            exit(0);
        }
        sendJson(false, $emptyMsg, [], 422);
    }

    // Cập nhật mốc thời gian tự bổ sung để tránh API chạy lại ngay sau khi admin vừa làm mới
    $stampFile = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'cinego_schedule_topup.ts';
    @file_put_contents($stampFile, (string)time(), LOCK_EX);

    $msg = "Đã làm mới lịch chiếu 7 ngày tới: tạo {$result['inserted_showtimes']} suất chiếu mới (hôm nay hiện có {$result['today_showtimes']} suất mở bán sau thời điểm hiện tại >= 30 phút; giữ nguyên toàn bộ vé đã đặt).";

    if (PHP_SAPI === 'cli') {
        echo $msg . PHP_EOL;
        exit(0);
    }

    sendJson(true, $msg, [
        'inserted_showtimes' => $result['inserted_showtimes'],
        'removed_unbooked'   => $result['removed_unbooked'],
        'today_showtimes'    => $result['today_showtimes'],
    ]);
} catch (Throwable $ex) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('[CineGo ReseedDates] ' . $ex->getMessage());
    if (PHP_SAPI === 'cli') {
        fwrite(STDERR, "Không thể cập nhật lịch chiếu mẫu: " . $ex->getMessage() . "\n");
        exit(1);
    }
    sendJson(false, 'Không thể cập nhật lịch chiếu mẫu.', [], 500);
} finally {
    if ($lockAcquired && isset($pdo)) {
        try {
            $pdo->query("SELECT RELEASE_LOCK('cinego_schedule_topup')");
        } catch (Throwable) {
        }
    }
}
