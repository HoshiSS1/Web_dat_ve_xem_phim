<?php
// includes/schedule_service.php

declare(strict_types=1);

// Đồng bộ ngày khởi chiếu và trạng thái phim theo ngày hiện tại
function syncMovieReleaseLifecycle(PDO $pdo, bool $forceRefreshDates = false): void
{
    $futureComingCount = (int)$pdo->query("
        SELECT COUNT(*)
        FROM movies
        WHERE status = 'coming_soon' AND release_date > CURDATE()
    ")->fetchColumn();

    $overdueComingIds = $pdo->query("
        SELECT id
        FROM movies
        WHERE status = 'coming_soon' AND release_date <= CURDATE()
        ORDER BY release_date ASC, id ASC
    ")->fetchAll(PDO::FETCH_COLUMN);

    if (!empty($overdueComingIds)) {
        if ($futureComingCount >= 4 && !$forceRefreshDates) {
            $promoteStmt = $pdo->prepare("UPDATE movies SET status = 'now_showing' WHERE id = :id");
            foreach ($overdueComingIds as $mid) {
                $promoteStmt->execute([':id' => (int)$mid]);
            }
        } else {
            $shiftComingStmt = $pdo->prepare("
                UPDATE movies
                SET release_date = DATE_ADD(CURDATE(), INTERVAL :offset_days DAY)
                WHERE id = :id
            ");
            foreach ($overdueComingIds as $idx => $mid) {
                $offsetDays = 7 + ($idx * 3);
                $shiftComingStmt->execute([
                    ':offset_days' => $offsetDays,
                    ':id'          => (int)$mid,
                ]);
            }
        }
    }

    if ($forceRefreshDates) {
        $allComingIds = $pdo->query("
            SELECT id
            FROM movies
            WHERE status = 'coming_soon'
            ORDER BY id ASC
        ")->fetchAll(PDO::FETCH_COLUMN);

        $updComingStmt = $pdo->prepare("
            UPDATE movies
            SET release_date = DATE_ADD(CURDATE(), INTERVAL :offset_days DAY)
            WHERE id = :id
        ");
        foreach ($allComingIds as $idx => $mid) {
            $updComingStmt->execute([
                ':offset_days' => 7 + ($idx * 3),
                ':id'          => (int)$mid,
            ]);
        }
    }

    // Làm mới ngày khởi chiếu nếu phim đang chiếu quá cũ (> 45 ngày)
    $latestNowShowing = $pdo->query("
        SELECT MAX(release_date)
        FROM movies
        WHERE status = 'now_showing'
    ")->fetchColumn();

    $isNowShowingStale = is_string($latestNowShowing)
        && $latestNowShowing !== ''
        && strtotime($latestNowShowing) < strtotime('-45 days');

    if ($forceRefreshDates || $isNowShowingStale) {
        $nowShowingIds = $pdo->query("
            SELECT id
            FROM movies
            WHERE status = 'now_showing'
            ORDER BY id ASC
        ")->fetchAll(PDO::FETCH_COLUMN);

        $updNowStmt = $pdo->prepare("
            UPDATE movies
            SET release_date = DATE_SUB(CURDATE(), INTERVAL :offset_days DAY)
            WHERE id = :id
        ");
        foreach ($nowShowingIds as $idx => $mid) {
            $updNowStmt->execute([
                ':offset_days' => 2 + ($idx * 2),
                ':id'          => (int)$mid,
            ]);
        }
    }
}

// Đảm bảo có đủ suất chiếu cho $days ngày tới (tùy chọn xóa suất chưa đặt khi làm mới)
function ensureUpcomingShowtimes(PDO $pdo, int $days = 7, bool $replaceUnbooked = false): array
{
    $days = max(1, min(30, $days));
    $startedTx = !$pdo->inTransaction();
    if ($startedTx) {
        $pdo->beginTransaction();
    }

    try {
        syncMovieReleaseLifecycle($pdo, $replaceUnbooked);

        // Lấy phim đang chiếu và phòng hoạt động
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
            if ($startedTx && $pdo->inTransaction()) {
                $pdo->rollBack();
            }
            return [
                'inserted_showtimes' => 0,
                'removed_unbooked'   => 0,
                'today_showtimes'    => 0,
                'empty_catalog'      => true,
            ];
        }

        // Xóa suất chưa có vé/giữ ghế nếu chạy chế độ làm mới toàn bộ
        $removedUnbooked = 0;
        if ($replaceUnbooked) {
            $delStmt = $pdo->prepare("
                DELETE st FROM showtimes st
                WHERE st.start_time >= CURDATE()
                  AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.showtime_id = st.id)
                  AND NOT EXISTS (SELECT 1 FROM seat_holds sh WHERE sh.showtime_id = st.id AND sh.expires_at > NOW())
            ");
            $delStmt->execute();
            $removedUnbooked = $delStmt->rowCount();
        }

        // Khóa các suất chiếu hiện có từ hôm nay để tránh xếp trùng lịch phòng
        $existingStmt = $pdo->query("
            SELECT id, movie_id, room_id, start_time, end_time, status
            FROM showtimes
            WHERE start_time >= CURDATE()
            FOR UPDATE
        ");
        $existingShowtimes = $existingStmt->fetchAll();

        $roomBusy = [];
        foreach ($rooms as $r) {
            $roomBusy[(int)$r['id']] = [];
        }

        $movieDayCounts = [];
        $nowTs = time();
        $todayStr = date('Y-m-d', $nowTs);
        $todayScheduledCount = 0;
        // Hôm nay chỉ xếp từ NOW() + 32 phút, làm tròn lên bội số 5 phút
        $minTodayStartTs = (int)(ceil(($nowTs + 32 * 60) / 300) * 300);

        foreach ($existingShowtimes as $ex) {
            $rid = (int)$ex['room_id'];
            $mid = (int)$ex['movie_id'];
            $stStatus = (string)$ex['status'];
            $sTs = strtotime((string)$ex['start_time']);
            $eTs = strtotime((string)$ex['end_time']);
            $dKey = date('Y-m-d', $sTs);

            // Chỉ suất đang 'scheduled' mới chiếm phòng chiếu
            if ($stStatus === 'scheduled' && isset($roomBusy[$rid])) {
                $roomBusy[$rid][] = ['start' => $sTs, 'end' => $eTs];
            }

            // Suất 'cancelled' vẫn tính vào định mức ngày để không tự động tạo lại
            if ($stStatus === 'cancelled' || ($stStatus === 'scheduled' && $sTs > $nowTs)) {
                $movieDayCounts[$dKey][$mid] = ($movieDayCounts[$dKey][$mid] ?? 0) + 1;
            }

            if ($stStatus === 'scheduled' && $dKey === $todayStr && $sTs > $nowTs) {
                $todayScheduledCount++;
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

        // 7 mốc giờ chuẩn trong ngày giúp 1 phòng chứa tối đa 7 suất không chồng lấn
        $dailySlotClocks = ['07:30', '10:00', '12:30', '15:05', '17:40', '20:10', '22:40'];
        $roomIds = array_map(static fn(array $r): int => (int)$r['id'], $rooms);
        $roomCount = count($roomIds);
        $insertedCount = 0;

        for ($dayOffset = 0; $dayOffset < $days; $dayOffset++) {
            $dateStr = date('Y-m-d', strtotime("+{$dayOffset} days", $nowTs));
            $dayEndMaxTs = strtotime("{$dateStr} 23:55:00");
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
                                    if ($dayOffset === 0) {
                                        $todayScheduledCount++;
                                    }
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

                    // Dự phòng sát nửa đêm: đảm bảo hôm nay luôn có ít nhất 1 suất >= NOW() + 30p nếu còn chỗ
                    if (!$placed && $dayOffset === 0 && $todayScheduledCount === 0) {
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
                                $movieDayCounts[$dateStr][$mid] = ($movieDayCounts[$dateStr][$mid] ?? 0) + 1;
                                $insertedCount++;
                                $todayScheduledCount++;
                            }
                        }
                    }
                }
            }
        }

        if ($startedTx && $pdo->inTransaction()) {
            $pdo->commit();
        }

        return [
            'inserted_showtimes' => $insertedCount,
            'removed_unbooked'   => $removedUnbooked,
            'today_showtimes'    => $todayScheduledCount,
            'empty_catalog'      => false,
        ];
    } catch (Throwable $ex) {
        if ($startedTx && $pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $ex;
    }
}

// Tự động bổ sung lịch chiếu định kỳ (tối đa 1 lần / $intervalSeconds giây)
function autoTopUpUpcomingShowtimes(PDO $pdo, int $days = 7, int $intervalSeconds = 600): void
{
    if (!defined('AUTO_SCHEDULE') || !AUTO_SCHEDULE) {
        return;
    }

    $stampFile = rtrim(sys_get_temp_dir(), '/\\') . DIRECTORY_SEPARATOR . 'cinego_schedule_topup.ts';
    $now = time();

    if (is_file($stampFile)) {
        $lastRun = (int)trim((string)@file_get_contents($stampFile));
        if ($lastRun > 0 && ($now - $lastRun) < $intervalSeconds) {
            return;
        }
    }

    $lockAcquired = false;
    try {
        $lockStmt = $pdo->query("SELECT GET_LOCK('cinego_schedule_topup', 0)");
        if ((int)$lockStmt->fetchColumn() !== 1) {
            return;
        }
        $lockAcquired = true;

        // Kiểm tra lại mốc thời gian sau khi lấy khóa để tránh 2 request sát nhau chạy trùng
        if (is_file($stampFile)) {
            $lastRun = (int)trim((string)@file_get_contents($stampFile));
            if ($lastRun > 0 && (time() - $lastRun) < $intervalSeconds) {
                return;
            }
        }

        ensureUpcomingShowtimes($pdo, $days, false);
        @file_put_contents($stampFile, (string)time(), LOCK_EX);
    } catch (Throwable $ex) {
        error_log('[CineGo AutoSchedule] ' . $ex->getMessage());
    } finally {
        if ($lockAcquired) {
            try {
                $pdo->query("SELECT RELEASE_LOCK('cinego_schedule_topup')");
            } catch (Throwable) {
            }
        }
    }
}
