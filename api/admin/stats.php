<?php
/**
 * ============================================================================
 * TÊN FILE: api/admin/stats.php
 * MỤC ĐÍCH: Cung cấp API Thống kê Doanh thu (Theo ngày, Theo phim, Tổng quan KPI)
 *           và Danh sách Vé đã bán (Có lọc theo Ngày, theo Phim, theo Trạng thái).
 * AI GỌI FILE NÀY: Giao diện quản trị admin/index.html (admin/admin.js).
 * ĐẦU VÀO:
 *   - GET ?action=overview : Trả về KPI tổng quan + Doanh thu theo ngày + Doanh thu theo phim
 *   - GET ?action=bookings : Trả về danh sách vé đã bán (kèm bộ lọc &date=..., &movie_id=..., &status=...)
 * ĐẦU RA: JSON chuẩn.
 * ============================================================================
 */

declare(strict_types=1);

require_once __DIR__ . '/../../includes/auth.php';

// Kiểm tra quyền Admin ở phía Server
requireAdmin();

requireMethod('GET');

$action = $_GET['action'] ?? 'overview';

try {
    switch ($action) {
        case 'overview':
            handleAdminStatsOverview();
            break;

        case 'bookings':
            handleAdminListBookings();
            break;

        default:
            sendJson(false, 'Hành động (action) không hợp lệ trong api/admin/stats.php.', [], 400);
    }
} catch (PDOException $pdoEx) {
    error_log('[CineGo Admin Stats PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi cơ sở dữ liệu khi tải báo cáo thống kê.', [], 500);
} catch (Throwable $ex) {
    error_log('[CineGo Admin Stats] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi hệ thống khi xử lý thống kê.', [], 500);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 1: Thống kê tổng quan Dashboard + Doanh thu theo ngày + Doanh thu theo phim
 * Endpoint: GET /api/admin/stats.php?action=overview
 * ----------------------------------------------------------------------------
 */
function handleAdminStatsOverview(): void
{
    $pdo = getDB();

    // Bước 1: Tính các chỉ số KPI tổng quan trên toàn hệ thống
    $kpiSql = "
        SELECT
            COALESCE(SUM(CASE WHEN status = 'paid' THEN total_amount ELSE 0 END), 0) AS total_revenue,
            COUNT(CASE WHEN status = 'paid' THEN 1 END) AS paid_bookings_count,
            COUNT(CASE WHEN status = 'cancelled' THEN 1 END) AS cancelled_bookings_count,
            (SELECT COUNT(*) FROM booking_seats) AS total_seats_sold,
            (SELECT COUNT(*) FROM movies WHERE status = 'now_showing') AS active_movies_count,
            (SELECT COUNT(*) FROM users WHERE role = 'member') AS total_members_count
        FROM bookings
    ";
    $kpi = $pdo->query($kpiSql)->fetch();

    // Bước 2: Thống kê doanh thu theo ngày chiếu (hoặc ngày đặt) của các đơn vé hợp lệ (status = 'paid')
    $dailyStmt = $pdo->query("
        SELECT
            DATE(st.start_time) AS report_date,
            COUNT(b.id) AS orders_count,
            COALESCE(SUM(b.total_amount), 0) AS revenue
        FROM bookings b
        INNER JOIN showtimes st ON st.id = b.showtime_id
        WHERE b.status = 'paid'
        GROUP BY DATE(st.start_time)
        ORDER BY report_date ASC
        LIMIT 14
    ");
    $revenueByDate = $dailyStmt->fetchAll();

    foreach ($revenueByDate as &$d) {
        $d['orders_count'] = (int)$d['orders_count'];
        $d['revenue']      = (float)$d['revenue'];
        $d['date_label']   = date('d/m/Y', strtotime((string)$d['report_date']));
    }
    unset($d);

    // Bước 3: Thống kê doanh thu và số vé bán theo từng bộ phim (Top phim doanh thu cao nhất)
    $movieStatsStmt = $pdo->query("
        SELECT
            m.id AS movie_id,
            m.title AS movie_title,
            m.status AS movie_status,
            COUNT(DISTINCT CASE WHEN b.status = 'paid' THEN b.id END) AS paid_orders,
            COUNT(bs.id) AS seats_sold,
            COALESCE(SUM(CASE WHEN b.status = 'paid' THEN b.total_amount ELSE 0 END), 0) AS revenue
        FROM movies m
        LEFT JOIN showtimes st ON st.movie_id = m.id
        LEFT JOIN bookings b ON b.showtime_id = st.id AND b.status = 'paid'
        LEFT JOIN booking_seats bs ON bs.booking_id = b.id
        GROUP BY m.id
        ORDER BY revenue DESC, seats_sold DESC, m.id ASC
    ");
    $revenueByMovie = $movieStatsStmt->fetchAll();

    foreach ($revenueByMovie as &$m) {
        $m['movie_id']    = (int)$m['movie_id'];
        $m['paid_orders'] = (int)$m['paid_orders'];
        $m['seats_sold']  = (int)$m['seats_sold'];
        $m['revenue']     = (float)$m['revenue'];
    }
    unset($m);

    sendJson(true, 'Tải dữ liệu thống kê Dashboard thành công.', [
        'kpi' => [
            'total_revenue'            => (float)($kpi['total_revenue'] ?? 0),
            'paid_bookings_count'      => (int)($kpi['paid_bookings_count'] ?? 0),
            'cancelled_bookings_count' => (int)($kpi['cancelled_bookings_count'] ?? 0),
            'total_seats_sold'         => (int)($kpi['total_seats_sold'] ?? 0),
            'active_movies_count'      => (int)($kpi['active_movies_count'] ?? 0),
            'total_members_count'      => (int)($kpi['total_members_count'] ?? 0),
        ],
        'revenue_by_date'  => $revenueByDate,
        'revenue_by_movie' => $revenueByMovie,
    ]);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 2: Lấy danh sách Vé đã bán có bộ lọc theo Ngày chiếu, theo Phim, theo Trạng thái
 * Endpoint: GET /api/admin/stats.php?action=bookings&date=...&movie_id=...&status=...
 * ----------------------------------------------------------------------------
 */
function handleAdminListBookings(): void
{
    $pdo = getDB();

    $filterDate   = cleanInput($_GET['date'] ?? '');
    $filterMovie  = filter_input(INPUT_GET, 'movie_id', FILTER_VALIDATE_INT);
    $filterStatus = cleanInput($_GET['status'] ?? 'all');

    $whereClauses = ['1 = 1'];
    $params = [];

    if ($filterDate !== '' && preg_match('/^\d{4}-\d{2}-\d{2}$/', $filterDate)) {
        $whereClauses[] = 'DATE(st.start_time) = :filter_date';
        $params[':filter_date'] = $filterDate;
    }

    if ($filterMovie && $filterMovie > 0) {
        $whereClauses[] = 'st.movie_id = :movie_id';
        $params[':movie_id'] = $filterMovie;
    }

    if (in_array($filterStatus, ['paid', 'cancelled'], true)) {
        $whereClauses[] = 'b.status = :status';
        $params[':status'] = $filterStatus;
    }

    $whereSql = implode(' AND ', $whereClauses);

    $sql = "
        SELECT
            b.id AS booking_id,
            b.booking_code,
            b.seat_snapshot,
            b.total_amount,
            b.payment_method,
            b.status,
            b.booked_at,
            b.cancelled_at,
            u.full_name AS customer_name,
            u.email AS customer_email,
            u.phone AS customer_phone,
            st.start_time,
            m.id AS movie_id,
            m.title AS movie_title,
            r.name AS room_name
        FROM bookings b
        INNER JOIN users u ON u.id = b.user_id
        INNER JOIN showtimes st ON st.id = b.showtime_id
        INNER JOIN movies m ON m.id = st.movie_id
        INNER JOIN rooms r ON r.id = st.room_id
        WHERE {$whereSql}
        ORDER BY b.booked_at DESC, b.id DESC
        LIMIT 200
    ";

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $rows = $stmt->fetchAll();

    $filteredRevenue = 0.0;
    foreach ($rows as &$r) {
        $r['booking_id']   = (int)$r['booking_id'];
        $r['total_amount'] = (float)$r['total_amount'];
        $r['show_time_vi'] = date('H:i d/m/Y', strtotime((string)$r['start_time']));
        $r['booked_at_vi'] = date('H:i d/m/Y', strtotime((string)$r['booked_at']));
        if ($r['status'] === 'paid') {
            $filteredRevenue += $r['total_amount'];
        }
    }
    unset($r);

    sendJson(true, 'Tải danh sách vé bán thành công.', [
        'bookings'         => $rows,
        'total_count'      => count($rows),
        'filtered_revenue' => $filteredRevenue,
    ]);
}

