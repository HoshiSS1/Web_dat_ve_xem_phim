<?php
/**
 * ============================================================================
 * TÊN FILE: api/concurrency_test.php
 * MỤC ĐÍCH: Công cụ mô phỏng & kiểm thử tình huống tranh chấp đồng thời
 *           (Concurrency / Race Condition): 2 thành viên (Minh Hưng & Gia Huy)
 *           cùng bấm Giữ hoặc Đặt CÙNG MỘT GHẾ tại cùng một thời điểm.
 *           Phục vụ sinh viên kiểm thử, chụp ảnh màn hình đưa vào Báo cáo đồ án
 *           và demo trực tiếp trước Giảng viên khi bảo vệ.
 * AI GỌI FILE NÀY:
 *   - Giao diện kiểm thử: public/concurrency-test.html (Bắn Promise.all song song)
 *   - Hoặc chạy trực tiếp bằng dòng lệnh CLI: C:\xampp\php\php.exe api/concurrency_test.php
 * ĐẦU VÀO: showtime_id, seat_id, actor_user_id (2 = Minh Hưng, 3 = Gia Huy).
 * ĐẦU RA: Kết quả từng người (Ai thành công HTTP 200/201, Ai bị chặn HTTP 409) kèm thời gian ms.
 * ============================================================================
 */

declare(strict_types=1);

require_once __DIR__ . '/../includes/auth.php';
require_once __DIR__ . '/../includes/seat_service.php';

// ============================================================================
// CHẾ ĐỘ 1: CHẠY TRỰC TIẾP TỪ DÒNG LỆNH (CLI) ĐỂ KIỂM THỬ NHANH
// Lệnh chạy: C:\xampp\php\php.exe api/concurrency_test.php
// ============================================================================
if (PHP_SAPI === 'cli' && realpath(__FILE__) === realpath($_SERVER['SCRIPT_FILENAME'] ?? '')) {
    runCliConcurrencySimulation();
    exit(0);
}

// ============================================================================
// CHẾ ĐỘ 2: PHỤC VỤ GIAO DIỆN WEB (public/concurrency-test.html) QUA FETCH API
// ============================================================================
$action = $_GET['action'] ?? 'status';

try {
    $pdo = getDB();

    switch ($action) {
        case 'targets':
            // Trả về danh sách suất chiếu SẮP TỚI kèm các ghế VIP/Đôi còn trống
            // để trang concurrency-test.html tự động nạp (không hard-code ID suất chiếu cũ)
            requireMethod('GET');
            sendJson(true, 'Tải danh sách suất chiếu & ghế kiểm thử thành công.', [
                'showtimes' => getConcurrencyTargets($pdo),
            ]);
            break;

        case 'prepare_seat':
            // Đưa ghế thử nghiệm về trạng thái TRỐNG để chuẩn bị bắn 2 request song song (Yêu cầu quyền Admin + CSRF)
            requireMethod('POST');
            requireAdmin();
            $input = getJsonInput();
            verifyCsrfToken($input);
            session_write_close();

            $showtimeId = (int)($input['showtime_id'] ?? 7);
            $seatId     = (int)($input['seat_id'] ?? 22);

            $pdo->prepare('DELETE FROM seat_holds WHERE showtime_id = :st AND seat_id = :s')
                ->execute([':st' => $showtimeId, ':s' => $seatId]);

            sendJson(true, 'Đã làm sạch trạng thái giữ tạm của ghế để sẵn sàng bắn 2 request song song.', [
                'showtime_id' => $showtimeId,
                'seat_id'     => $seatId,
            ]);
            break;

        case 'race_hold_and_book':
            // Mỗi request đại diện cho 1 thành viên (User 2 hoặc User 3) bấm giữ & đặt ghế (Yêu cầu quyền Admin + CSRF)
            requireMethod('POST');
            requireAdmin();
            $input = getJsonInput();
            verifyCsrfToken($input);
            // Giải phóng khóa file Session ngay sau khi xác thực Admin để 2 request Promise.all chạy song song thật sự
            session_write_close();

            $showtimeId  = (int)($input['showtime_id'] ?? 7);
            $seatId      = (int)($input['seat_id'] ?? 22);
            $actorUserId = (int)($input['actor_user_id'] ?? 2);
            if (!in_array($actorUserId, [2, 3], true)) {
                $actorUserId = 2;
            }
            $mode        = cleanInput($input['mode'] ?? 'hold_and_book'); // 'hold_only' | 'hold_and_book'

            $startMicro = microtime(true);
            $startedAt  = date('H:i:s') . '.' . sprintf('%03d', (int)(($startMicro - floor($startMicro)) * 1000));

            // Lấy tên thành viên mô phỏng
            $uStmt = $pdo->prepare('SELECT id, full_name, email FROM users WHERE id = :id LIMIT 1');
            $uStmt->execute([':id' => $actorUserId]);
            $actor = $uStmt->fetch() ?: ['id' => $actorUserId, 'full_name' => "User #{$actorUserId}", 'email' => ''];

            // Bước A: Thử giữ ghế bằng Transaction + SELECT ... FOR UPDATE
            $holdResult = holdSeatWithTransaction($pdo, $showtimeId, $seatId, $actorUserId);

            $finalResult = $holdResult;
            $bookingInfo = null;

            // Bước B: Nếu giữ ghế thành công và đang ở chế độ "Giữ & Đặt vé luôn"
            if ($holdResult['success'] && $mode === 'hold_and_book') {
                $bookResult = confirmBookingWithTransaction($pdo, $showtimeId, $actorUserId, 'SIMULATED_QR');
                $finalResult = $bookResult;
                $bookingInfo = $bookResult['booking'] ?? null;
            }

            $endMicro   = microtime(true);
            $finishedAt = date('H:i:s') . '.' . sprintf('%03d', (int)(($endMicro - floor($endMicro)) * 1000));
            $durationMs = round(($endMicro - $startMicro) * 1000, 2);

            sendJson($finalResult['success'], $finalResult['message'], [
                'actor'        => $actor,
                'showtime_id'  => $showtimeId,
                'seat_id'      => $seatId,
                'http_code'    => $finalResult['status_code'],
                'started_at'   => $startedAt,
                'finished_at'  => $finishedAt,
                'duration_ms'  => $durationMs,
                'booking'      => $bookingInfo,
            ], $finalResult['status_code']);
            break;

        default:
            sendJson(false, 'Action không hợp lệ trong api/concurrency_test.php.', [], 400);
    }
} catch (Throwable $ex) {
    error_log('[CineGo Concurrency] ' . $ex->getMessage());
    sendJson(false, 'Lỗi khi chạy mô phỏng tranh chấp ghế.', [], 500);
}

/**
 * Hàm chạy mô phỏng trực tiếp trên cửa sổ dòng lệnh (CLI) để sinh viên kiểm tra nhanh
 */
function runCliConcurrencySimulation(): void
{
    $pdo = getDB();

    // Tự động chọn suất chiếu sắp tới gần nhất và 1 ghế VIP/Đôi còn trống
    // (Không hard-code ID vì dữ liệu mẫu theo ngày sẽ bị "quá giờ" sau vài ngày)
    $targets = getConcurrencyTargets($pdo, 1);
    if (empty($targets) || empty($targets[0]['seats'])) {
        echo "Không tìm thấy suất chiếu sắp tới còn ghế trống. Hãy thêm suất chiếu mới trong trang Admin." . PHP_EOL;
        return;
    }
    $showtimeId = (int)$targets[0]['showtime_id'];
    $seatId     = (int)$targets[0]['seats'][0]['seat_id'];
    $seatLabel  = $targets[0]['seats'][0]['label'];

    echo "======================================================================" . PHP_EOL;
    echo " KỊCH BẢN MÔ PHỎNG 2 NGƯỜI CÙNG ĐẶT 1 GHẾ (CINEGO ĐÀ NẴNG)" . PHP_EOL;
    echo " Suất chiếu ID: {$showtimeId} ({$targets[0]['label']})" . PHP_EOL;
    echo " Ghế tranh chấp ID: {$seatId} ({$seatLabel})" . PHP_EOL;
    echo "======================================================================" . PHP_EOL;

    // Làm sạch trạng thái giữ tạm của ghế C6 trước khi test
    $pdo->prepare('DELETE FROM seat_holds WHERE showtime_id = :st AND seat_id = :s')
        ->execute([':st' => $showtimeId, ':s' => $seatId]);

    // 1. Người thứ nhất (Nguyễn Minh Hưng - user_id = 2) bấm giữ ghế C6
    $resUser1 = holdSeatWithTransaction($pdo, $showtimeId, $seatId, 2);
    echo "[Người dùng 1 - Nguyễn Minh Hưng (id=2)]: " . PHP_EOL;
    echo "  -> Trạng thái: " . ($resUser1['success'] ? 'THÀNH CÔNG (HTTP ' . $resUser1['status_code'] . ')' : 'THẤT BẠI (HTTP ' . $resUser1['status_code'] . ')') . PHP_EOL;
    echo "  -> Thông báo : " . $resUser1['message'] . PHP_EOL . PHP_EOL;

    // 2. Người thứ hai (Trần Gia Huy - user_id = 3) cùng bấm vào đúng ghế C6 ngay sau đó
    $resUser2 = holdSeatWithTransaction($pdo, $showtimeId, $seatId, 3);
    echo "[Người dùng 2 - Trần Gia Huy (id=3)]: " . PHP_EOL;
    echo "  -> Trạng thái: " . ($resUser2['success'] ? 'THÀNH CÔNG (HTTP ' . $resUser2['status_code'] . ')' : 'BỊ CHẶN AN TOÀN (HTTP ' . $resUser2['status_code'] . ')') . PHP_EOL;
    echo "  -> Thông báo : " . $resUser2['message'] . PHP_EOL;
    echo "======================================================================" . PHP_EOL;

    // Dọn dẹp: nhả ghế vừa giữ thử để không ảnh hưởng dữ liệu demo
    $pdo->prepare('DELETE FROM seat_holds WHERE showtime_id = :st AND seat_id = :s')
        ->execute([':st' => $showtimeId, ':s' => $seatId]);
}

/**
 * Lấy danh sách suất chiếu SẮP TỚI (chưa bắt đầu, chưa hủy) kèm tối đa 6 ghế VIP/Đôi
 * còn trống (chưa bán) để dùng làm mục tiêu kiểm thử tranh chấp.
 *
 * @param PDO $pdo   Kết nối CSDL
 * @param int $limit Số suất chiếu tối đa cần lấy
 * @return array Danh sách suất chiếu: [showtime_id, label, seats => [seat_id, label]]
 */
function getConcurrencyTargets(PDO $pdo, int $limit = 6): array
{
    $stStmt = $pdo->prepare(
        "SELECT st.id, st.room_id, st.start_time, m.title, r.name AS room_name
           FROM showtimes st
           JOIN movies m ON m.id = st.movie_id
           JOIN rooms r  ON r.id = st.room_id
          WHERE st.status = 'scheduled' AND st.start_time > NOW()
          ORDER BY st.start_time ASC
          LIMIT " . max(1, $limit)
    );
    $stStmt->execute();

    $seatStmt = $pdo->prepare(
        "SELECT s.id, s.seat_code, s.seat_type
           FROM seats s
          WHERE s.room_id = :room_id
            AND s.seat_type IN ('vip', 'couple')
            AND NOT EXISTS (
                SELECT 1 FROM booking_seats bs
                 WHERE bs.showtime_id = :showtime_id AND bs.seat_id = s.id
            )
          ORDER BY FIELD(s.seat_type, 'vip', 'couple'), s.seat_row, s.seat_col
          LIMIT 6"
    );

    $targets = [];
    foreach ($stStmt->fetchAll() as $st) {
        $seatStmt->execute([':room_id' => $st['room_id'], ':showtime_id' => $st['id']]);
        $seats = [];
        foreach ($seatStmt->fetchAll() as $seat) {
            $typeLabel = $seat['seat_type'] === 'vip' ? 'Ghế VIP' : 'Ghế Đôi';
            $seats[] = [
                'seat_id' => (int)$seat['id'],
                'label'   => "{$typeLabel} {$seat['seat_code']} (seat_id = {$seat['id']})",
            ];
        }
        if (empty($seats)) {
            continue;
        }
        $targets[] = [
            'showtime_id' => (int)$st['id'],
            'label'       => sprintf('Suất #%d — %s (%s - %s)', $st['id'], $st['title'],
                                date('H:i d/m', strtotime($st['start_time'])), $st['room_name']),
            'seats'       => $seats,
        ];
    }
    return $targets;
}

