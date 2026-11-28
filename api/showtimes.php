<?php
/**
 * ============================================================================
 * TÊN FILE: api/showtimes.php
 * MỤC ĐÍCH: Cung cấp API lấy danh sách suất chiếu theo ngày và/hoặc theo phim.
 *           Đảm bảo yêu cầu kỹ thuật:
 *           1. Suất chiếu đã qua giờ (start_time <= NOW()) TỰ ĐỘNG ẨN khỏi danh sách.
 *           2. Tính toán khung giờ (Sáng/Chiều/Tối/Cuối tuần) và giá vé tương ứng.
 *           3. Đếm số lượng ghế còn trống thực tế của từng suất chiếu.
 * AI GỌI FILE NÀY: Giao diện public/index.html và public/movie.html qua Fetch API.
 * ĐẦU VÀO:
 *   - GET ?date=YYYY-MM-DD (Tùy chọn, mặc định là ngày hôm nay theo giờ Server)
 *   - GET ?movie_id={id}   (Tùy chọn, lọc suất chiếu của 1 bộ phim cụ thể)
 * ĐẦU RA: JSON chuẩn chứa danh sách 7 ngày tới (date_tabs) và danh sách suất chiếu.
 * ============================================================================
 */

declare(strict_types=1);

require_once __DIR__ . '/../includes/db.php';
require_once __DIR__ . '/../includes/helpers.php';

requireMethod('GET');

try {
    $pdo = getDB();

    // Bước 1: Tạo danh sách 7 ngày liên tiếp tính từ hôm nay (Dùng cho thanh chọn ngày ở Frontend)
    $dayNamesVi = [
        1 => 'Thứ 2',
        2 => 'Thứ 3',
        3 => 'Thứ 4',
        4 => 'Thứ 5',
        5 => 'Thứ 6',
        6 => 'Thứ 7',
        7 => 'Chủ Nhật',
    ];

    $dateTabs = [];
    for ($i = 0; $i < 7; $i++) {
        $ts = strtotime("+{$i} days");
        $dateStr = date('Y-m-d', $ts);
        $dayOfWeek = (int)date('N', $ts);

        $dateTabs[] = [
            'date'         => $dateStr,
            'display_dm'   => date('d/m', $ts),
            'day_label'    => ($i === 0) ? 'Hôm nay' : (($i === 1) ? 'Ngày mai' : $dayNamesVi[$dayOfWeek]),
            'is_weekend'   => ($dayOfWeek >= 6),
        ];
    }

    // Bước 2: Đọc và kiểm tra tham số lọc date và movie_id
    $selectedDate = cleanInput($_GET['date'] ?? date('Y-m-d'));
    $movieId      = filter_input(INPUT_GET, 'movie_id', FILTER_VALIDATE_INT);

    // Kiểm tra định dạng ngày YYYY-MM-DD (hoặc cho phép 'all' khi xem tất cả suất của 1 phim)
    if ($selectedDate !== 'all' && !preg_match('/^\d{4}-\d{2}-\d{2}$/', $selectedDate)) {
        sendJson(false, 'Định dạng ngày lọc không hợp lệ (Yêu cầu: YYYY-MM-DD).', [], 400);
    }

    // Bước 3: Tải bảng giá price_rules lên bộ nhớ để tra cứu nhanh theo khung giờ
    $priceMap = [];
    $priceStmt = $pdo->query('SELECT seat_type, time_slot, price FROM price_rules');
    foreach ($priceStmt->fetchAll() as $rule) {
        $priceMap[$rule['time_slot']][$rule['seat_type']] = (float)$rule['price'];
    }

    // Bước 4: Xây dựng câu truy vấn lấy suất chiếu
    // QUAN TRỌNG: Điều kiện "st.start_time > NOW()" đảm bảo mọi suất chiếu đã qua giờ
    //             sẽ tự động biến mất khỏi danh sách của khách hàng!
    $whereClauses = [
        "st.status = 'scheduled'",
        "st.start_time > NOW()",
        "r.status = 'active'",
        "m.status != 'ended'"
    ];
    $params = [];

    if ($selectedDate !== 'all') {
        $whereClauses[] = 'DATE(st.start_time) = :selected_date';
        $params[':selected_date'] = $selectedDate;
    }

    if ($movieId && $movieId > 0) {
        $whereClauses[] = 'st.movie_id = :movie_id';
        $params[':movie_id'] = $movieId;
    }

    $whereSql = implode(' AND ', $whereClauses);

    // Bước 5: Truy vấn suất chiếu kèm tổng ghế, số ghế đã đặt, và số ghế đang giữ tạm còn hạn
    $sql = "
        SELECT
            st.id AS showtime_id,
            st.movie_id,
            st.room_id,
            st.start_time,
            st.end_time,
            st.base_price,
            m.title AS movie_title,
            m.slug AS movie_slug,
            m.genre AS movie_genre,
            m.duration_minutes,
            m.age_rating,
            m.poster_url,
            r.name AS room_name,
            r.screen_type,
            (
                SELECT COUNT(*)
                FROM seats s
                WHERE s.room_id = st.room_id AND s.is_active = 1
            ) AS total_seats,
            (
                SELECT COUNT(*)
                FROM booking_seats bs
                WHERE bs.showtime_id = st.id
            ) AS booked_seats,
            (
                SELECT COUNT(*)
                FROM seat_holds sh
                WHERE sh.showtime_id = st.id AND sh.expires_at > NOW()
            ) AS held_seats
        FROM showtimes st
        INNER JOIN movies m ON m.id = st.movie_id
        INNER JOIN rooms r ON r.id = st.room_id
        WHERE {$whereSql}
        ORDER BY st.start_time ASC, m.id ASC
    ";

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $rows = $stmt->fetchAll();

    // Bước 6: Bổ sung thông tin khung giờ, giá vé từng loại ghế và số ghế trống còn lại
    $showtimes = [];
    foreach ($rows as $row) {
        $startTime = (string)$row['start_time'];
        $endTime   = (string)$row['end_time'];
        $timeSlot  = getTimeSlotFromDateTime($startTime);

        $totalSeats    = (int)$row['total_seats'];
        $bookedSeats   = (int)$row['booked_seats'];
        $heldSeats     = (int)$row['held_seats'];
        $availableSeats = max(0, $totalSeats - $bookedSeats - $heldSeats);

        $standardPrice = $priceMap[$timeSlot]['standard'] ?? (float)$row['base_price'];
        $vipPrice      = $priceMap[$timeSlot]['vip'] ?? ($standardPrice + 15000);
        $couplePrice   = $priceMap[$timeSlot]['couple'] ?? ($standardPrice * 2);

        $showtimes[] = [
            'showtime_id'      => (int)$row['showtime_id'],
            'movie_id'         => (int)$row['movie_id'],
            'movie_title'      => $row['movie_title'],
            'movie_genre'      => $row['movie_genre'],
            'duration_minutes' => (int)$row['duration_minutes'],
            'age_rating'       => $row['age_rating'],
            'poster_url'       => $row['poster_url'],
            'room_id'          => (int)$row['room_id'],
            'room_name'        => $row['room_name'],
            'screen_type'      => $row['screen_type'],
            'start_time'       => $startTime,
            'end_time'         => $endTime,
            'show_date'        => date('Y-m-d', strtotime($startTime)),
            'start_clock'      => date('H:i', strtotime($startTime)),
            'end_clock'        => date('H:i', strtotime($endTime)),
            'time_slot'        => $timeSlot,
            'time_slot_label'  => getTimeSlotLabel($timeSlot),
            'standard_price'   => $standardPrice,
            'vip_price'        => $vipPrice,
            'couple_price'     => $couplePrice,
            'total_seats'      => $totalSeats,
            'available_seats'  => $availableSeats,
        ];
    }

    sendJson(true, 'Tải danh sách suất chiếu thành công.', [
        'selected_date' => $selectedDate,
        'date_tabs'     => $dateTabs,
        'showtimes'     => $showtimes,
        'total'         => count($showtimes)
    ]);
} catch (PDOException $pdoEx) {
    error_log('[CineGo Showtimes PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi cơ sở dữ liệu khi tải lịch chiếu.', [], 500);
} catch (Throwable $ex) {
    error_log('[CineGo Showtimes] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi khi xử lý lịch chiếu.', [], 500);
}

