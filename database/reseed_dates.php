<?php
/**
 * ============================================================================
 * TÊN FILE: database/reseed_dates.php
 * MỤC ĐÍCH: Làm mới lịch suất chiếu mẫu cho 7 ngày tới (CURDATE() .. +6 ngày):
 *           - Sử dụng khóa phân tán MySQL GET_LOCK('cinego_reseed_dates', 5)
 *             và Transaction để chống 2 tiến trình chạy trùng cùng lúc.
 *           - Giữ nguyên 100% các suất chiếu đã có đơn đặt vé (bookings) để
 *             bảo toàn lịch sử vé đã mua của người dùng.
 *           - Dọn các suất chưa có vé bán từ hôm nay trở đi rồi sinh mới lịch:
 *             + Mỗi bộ phim đang chiếu (status = 'now_showing') có ít nhất
 *               3 suất mỗi ngày trải đều Sáng / Chiều / Tối trong 7 ngày tới.
 *             + Riêng "hôm nay" (CURDATE()), mọi suất mới tạo đều có thời điểm
 *               bắt đầu sau thời điểm chạy script ít nhất 30 phút (không bao giờ
 *               tạo suất đã qua giờ) và không trùng giờ phòng với suất đã bán vé.
 * CÁCH CHẠY:
 *   - Qua CLI trước giờ bảo vệ: php database/reseed_dates.php
 *   - Qua HTTP (chỉ Admin): POST /api/admin/showtimes.php?action=reseed_dates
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

    // 1. Lấy danh sách phim đang chiếu và phòng chiếu đang hoạt động
    $movies = $pdo->query("
        SELECT id, title, duration_minutes
        FROM movies
        WHERE status = 'now_showing'
        ORDER BY id ASC
    ")->fetchAll();

    $rooms = $pdo->query("
        SELECT id, name
        FROM rooms
        WHERE status = 'active'
        ORDER BY id ASC
    ")->fetchAll();

    if (empty($movies) || empty($rooms)) {
        $pdo->rollBack();
        $pdo->query("SELECT RELEASE_LOCK('cinego_reseed_dates')");
        $emptyMsg = 'Chưa có phim đang chiếu hoặc phòng chiếu hoạt động để xếp lịch.';
        if (PHP_SAPI === 'cli') {
            echo $emptyMsg . PHP_EOL;
            exit(0);
        }
        sendJson(false, $emptyMsg, [], 422);
    }

    // 2. Xóa các suất chiếu CHƯA CÓ VÉ BÁN và chưa có ai đang giữ ghế từ hôm nay trở đi
    //    (Giữ lại các suất quá khứ hôm qua để kiểm chứng tính năng tự ẩn suất đã qua,
    //     và giữ nguyên 100% các suất đã có đơn vé trong bảng bookings)
    $delStmt = $pdo->prepare("
        DELETE st FROM showtimes st
        WHERE st.start_time >= CURDATE()
          AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.showtime_id = st.id)
          AND NOT EXISTS (SELECT 1 FROM seat_holds sh WHERE sh.showtime_id = st.id AND sh.expires_at > NOW())
    ");
    $delStmt->execute();
    $removedUnbooked = $delStmt->rowCount();

    // 3. Đọc các suất đã có vé/giữ ghế từ hôm nay trở đi để chống xếp trùng phòng & đếm số suất sẵn có
    $existingStmt = $pdo->query("
        SELECT id, movie_id, room_id, start_time, end_time
        FROM showtimes
        WHERE status = 'scheduled'
          AND start_time >= CURDATE()
        FOR UPDATE
    ");
    $existingShowtimes = $existingStmt->fetchAll();

    // Mảng lưu các khoảng bận của từng phòng: roomBusy[roomId] = [['start' => ts, 'end' => ts], ...]
    $roomBusy = [];
    foreach ($rooms as $r) {
        $roomBusy[(int)$r['id']] = [];
    }
    // Đếm số suất hợp lệ đang có theo [dateStr][movieId]
    $movieDayCounts = [];
    $nowTs = time();
    $minTodayStartTs = (int)(ceil(($nowTs + 32 * 60) / 300) * 300); // Làm tròn lên bội số 5 phút, >= NOW() + 32 phút

    foreach ($existingShowtimes as $ex) {
        $rid = (int)$ex['room_id'];
        $sTs = strtotime((string)$ex['start_time']);
        $eTs = strtotime((string)$ex['end_time']);
        if (isset($roomBusy[$rid])) {
            $roomBusy[$rid][] = ['start' => $sTs, 'end' => $eTs];
        }
        if ($sTs > $nowTs) {
            $dKey = date('Y-m-d', $sTs);
            $mid = (int)$ex['movie_id'];
            $movieDayCounts[$dKey][$mid] = ($movieDayCounts[$dKey][$mid] ?? 0) + 1;
        }
    }

    $isRoomFree = static function (array $intervals, int $candStart, int $candEnd): bool {
        foreach ($intervals as $iv) {
            if ($iv['start'] < $candEnd && $iv['end'] > $candStart) {
                return false;
            }
        }
        return true;
    };

    $insertStmt = $pdo->prepare("
        INSERT INTO showtimes (movie_id, room_id, start_time, end_time, base_price, status)
        VALUES (:movie_id, :room_id, :start_time, :end_time, 65000.00, 'scheduled')
    ");

    // 7 mốc giờ chuẩn trong ngày (07:30 -> 22:35) giúp 1 phòng chứa tối đa 7 suất (~135p) không chồng lấn
    $dailySlotClocks = ['07:30', '10:00', '12:30', '15:05', '17:40', '20:10', '22:40'];
    $roomIds = array_map(static fn(array $r): int => (int)$r['id'], $rooms);
    $roomCount = count($roomIds);
    $insertedCount = 0;

    for ($dayOffset = 0; $dayOffset < 7; $dayOffset++) {
        $dateStr = date('Y-m-d', strtotime("+{$dayOffset} days", $nowTs));
        $dayEndMaxTs = strtotime("{$dateStr} 23:55:00");

        // Với mỗi bộ phim đang chiếu, đảm bảo có ít nhất 3 suất trong ngày (với hôm nay chỉ xếp từ minTodayStartTs)
        $targetPerMovie = 3;

        for ($pass = 0; $pass < $targetPerMovie; $pass++) {
            foreach ($movies as $mIdx => $movie) {
                $mid = (int)$movie['id'];
                $durMin = max(60, (int)$movie['duration_minutes']);
                $totalSpanSec = ($durMin + 15) * 60;

                if (($movieDayCounts[$dateStr][$mid] ?? 0) > $pass) {
                    continue;
                }

                $placed = false;

                // Xoay vòng thứ tự phòng và khung giờ (Sáng / Chiều / Tối) để phân bổ đều
                $preferredSlotOrder = match ($pass) {
                    0 => [0, 1, 2, 3, 4, 5, 6],
                    1 => [2, 3, 4, 5, 6, 1, 0],
                    default => [4, 5, 6, 3, 2, 1, 0],
                };

                foreach ($preferredSlotOrder as $slotIdx) {
                    $clock = $dailySlotClocks[$slotIdx];
                    $candStart = strtotime("{$dateStr} {$clock}:00");
                    if ($dayOffset === 0 && $candStart < $minTodayStartTs) {
                        $candStart = $minTodayStartTs;
                    }
                    if ($candStart > $dayEndMaxTs) {
                        continue;
                    }

                    for ($rStep = 0; $rStep < $roomCount; $rStep++) {
                        $rid = $roomIds[($mIdx + $pass + $rStep) % $roomCount];
                        // Nếu dồn về minTodayStartTs thì tịnh tiến nhẹ để tìm khoảng trống kế tiếp trong phòng
                        $tryStart = $candStart;
                        while ($tryStart <= $dayEndMaxTs) {
                            $tryEnd = $tryStart + $totalSpanSec;
                            if ($isRoomFree($roomBusy[$rid], $tryStart, $tryEnd)) {
                                $insertStmt->execute([
                                    ':movie_id'   => $mid,
                                    ':room_id'    => $rid,
                                    ':start_time' => date('Y-m-d H:i:s', $tryStart),
                                    ':end_time'   => date('Y-m-d H:i:s', $tryEnd),
                                ]);
                                $roomBusy[$rid][] = ['start' => $tryStart, 'end' => $tryEnd];
                                $movieDayCounts[$dateStr][$mid] = ($movieDayCounts[$dateStr][$mid] ?? 0) + 1;
                                $insertedCount++;
                                $placed = true;
                                break 3;
                            }
                            if ($dayOffset !== 0) {
                                break;
                            }
                            $tryStart += 15 * 60;
                        }
                    }
                }

                // Dự phòng cho trường hợp chạy script sát nửa đêm (VD: 23:20): đảm bảo hôm nay luôn có ít nhất 1 suất >= NOW() + 30p
                if (!$placed && $dayOffset === 0 && array_sum($movieDayCounts[$dateStr] ?? []) === 0) {
                    $fallbackStart = max($minTodayStartTs, $nowTs + 31 * 60);
                    if (date('Y-m-d', $fallbackStart) === $dateStr) {
                        $rid = $roomIds[0];
                        $fallbackEnd = $fallbackStart + $totalSpanSec;
                        if ($isRoomFree($roomBusy[$rid], $fallbackStart, $fallbackEnd)) {
                            $insertStmt->execute([
                                ':movie_id'   => $mid,
                                ':room_id'    => $rid,
                                ':start_time' => date('Y-m-d H:i:s', $fallbackStart),
                                ':end_time'   => date('Y-m-d H:i:s', $fallbackEnd),
                            ]);
                            $roomBusy[$rid][] = ['start' => $fallbackStart, 'end' => $fallbackEnd];
                            $movieDayCounts[$dateStr][$mid] = 1;
                            $insertedCount++;
                        }
                    }
                }
            }
        }
    }

    $pdo->commit();
    $pdo->query("SELECT RELEASE_LOCK('cinego_reseed_dates')");

    $todayCount = array_sum($movieDayCounts[date('Y-m-d', $nowTs)] ?? []);
    $msg = "Đã làm mới lịch chiếu 7 ngày tới: tạo {$insertedCount} suất chiếu mới (hôm nay hiện có {$todayCount} suất mở bán sau thời điểm hiện tại >= 30 phút; giữ nguyên toàn bộ vé đã đặt).";

    if (PHP_SAPI === 'cli') {
        echo $msg . PHP_EOL;
        exit(0);
    }

    sendJson(true, $msg, [
        'inserted_showtimes' => $insertedCount,
        'removed_unbooked'   => $removedUnbooked,
        'today_showtimes'    => $todayCount,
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
        fwrite(STDERR, "Không thể cập nhật lịch chiếu mẫu: " . $ex->getMessage() . "\n");
        exit(1);
    }
    sendJson(false, 'Không thể cập nhật lịch chiếu mẫu.', [], 500);
}
