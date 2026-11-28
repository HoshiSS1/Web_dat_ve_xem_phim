<?php
/**
 * ============================================================================
 * TÊN FILE: api/movies.php
 * MỤC ĐÍCH: Cung cấp API lấy danh sách phim (Đang chiếu / Sắp chiếu / Tìm kiếm)
 *           và thông tin chi tiết của một bộ phim cho giao diện Khách & Thành viên.
 * AI GỌI FILE NÀY: Giao diện public/index.html, public/movies.html, public/movie.html
 *                  thông qua Fetch API.
 * ĐẦU VÀO:
 *   - GET ?action=list (mặc định): kèm tùy chọn &status=now_showing|coming_soon|all,
 *     &q=tu_khoa, &age_rating=P|K|T13|T16|T18
 *   - GET ?action=detail&id={movie_id}: lấy chi tiết 1 bộ phim
 * ĐẦU RA: JSON chuẩn {"success": true/false, "message": "...", "data": {...}}
 * ============================================================================
 */

declare(strict_types=1);

require_once __DIR__ . '/../includes/db.php';
require_once __DIR__ . '/../includes/helpers.php';

requireMethod('GET');

$action = $_GET['action'] ?? 'list';

try {
    switch ($action) {
        case 'list':
            handleListMovies();
            break;

        case 'detail':
            handleMovieDetail();
            break;

        default:
            sendJson(false, 'Hành động (action) không hợp lệ trong api/movies.php.', [], 400);
    }
} catch (PDOException $pdoEx) {
    error_log('[CineGo Movies PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi truy vấn cơ sở dữ liệu khi tải danh sách phim.', [], 500);
} catch (Throwable $ex) {
    error_log('[CineGo Movies] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi trên máy chủ khi xử lý thông tin phim.', [], 500);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 1: Lấy danh sách phim (Hỗ trợ lọc theo trạng thái, từ khóa, độ tuổi)
 * Endpoint: GET /api/movies.php?action=list&status=all&q=...&age_rating=...
 * ----------------------------------------------------------------------------
 */
function handleListMovies(): void
{
    $pdo = getDB();

    // Bước 1: Đọc và kiểm tra các tham số lọc từ URL
    $status    = cleanInput($_GET['status'] ?? 'all');
    $keyword   = cleanInput($_GET['q'] ?? '');
    $ageRating = cleanInput($_GET['age_rating'] ?? '');

    // Bước 2: Xây dựng mệnh đề WHERE động nhưng luôn dùng Prepared Statement
    // Chỉ hiển thị phim đang chiếu (now_showing) hoặc sắp chiếu (coming_soon) cho khách
    $whereClauses = ["m.status IN ('now_showing', 'coming_soon')"];
    $params = [];

    if (in_array($status, ['now_showing', 'coming_soon'], true)) {
        $whereClauses[] = 'm.status = :status';
        $params[':status'] = $status;
    }

    if (in_array($ageRating, ['P', 'K', 'T13', 'T16', 'T18'], true)) {
        $whereClauses[] = 'm.age_rating = :age_rating';
        $params[':age_rating'] = $ageRating;
    }

    if ($keyword !== '') {
        $whereClauses[] = '(m.title LIKE :kw1 OR m.genre LIKE :kw2 OR m.cast_members LIKE :kw3 OR m.director LIKE :kw4)';
        $likeValue = '%' . $keyword . '%';
        $params[':kw1'] = $likeValue;
        $params[':kw2'] = $likeValue;
        $params[':kw3'] = $likeValue;
        $params[':kw4'] = $likeValue;
    }

    $whereSql = implode(' AND ', $whereClauses);

    // Bước 3: Truy vấn danh sách phim kèm số lượng suất chiếu CHƯA QUA GIỜ (st.start_time > NOW())
    // Tại sao làm vậy: Giúp hiển thị trên thẻ phim biết ngay phim đó hiện có bao nhiêu suất sắp chiếu
    $sql = "
        SELECT
            m.id,
            m.title,
            m.slug,
            m.genre,
            m.duration_minutes,
            m.director,
            m.cast_members,
            m.age_rating,
            m.description,
            m.poster_url,
            m.trailer_url,
            m.release_date,
            m.status,
            COUNT(st.id) AS upcoming_showtimes_count
        FROM movies m
        LEFT JOIN showtimes st
            ON st.movie_id = m.id
            AND st.status = 'scheduled'
            AND st.start_time > NOW()
        WHERE {$whereSql}
        GROUP BY m.id
        ORDER BY
            FIELD(m.status, 'now_showing', 'coming_soon'),
            m.release_date DESC,
            m.id ASC
    ";

    $stmt = $pdo->prepare($sql);
    $stmt->execute($params);
    $movies = $stmt->fetchAll();

    // Bước 4: Chuẩn hóa kiểu dữ liệu trả về cho Client
    foreach ($movies as &$movie) {
        $movie['id']                       = (int)$movie['id'];
        $movie['duration_minutes']         = (int)$movie['duration_minutes'];
        $movie['upcoming_showtimes_count'] = (int)$movie['upcoming_showtimes_count'];
    }
    unset($movie);

    sendJson(true, 'Tải danh sách phim thành công.', [
        'movies' => $movies,
        'total'  => count($movies)
    ]);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 2: Lấy thông tin chi tiết 1 bộ phim + các ngày có suất chiếu chưa qua giờ
 * Endpoint: GET /api/movies.php?action=detail&id=1
 * ----------------------------------------------------------------------------
 */
function handleMovieDetail(): void
{
    $pdo = getDB();

    $movieId = filter_input(INPUT_GET, 'id', FILTER_VALIDATE_INT);
    if (!$movieId || $movieId <= 0) {
        sendJson(false, 'Mã phim (id) không hợp lệ.', [], 400);
    }

    // Bước 1: Lấy thông tin chi tiết bộ phim bằng Prepared Statement
    $stmt = $pdo->prepare("
        SELECT
            id, title, slug, genre, duration_minutes, director,
            cast_members, age_rating, description, poster_url,
            trailer_url, release_date, status
        FROM movies
        WHERE id = :id AND status IN ('now_showing', 'coming_soon')
        LIMIT 1
    ");
    $stmt->execute([':id' => $movieId]);
    $movie = $stmt->fetch();

    if (!$movie) {
        sendJson(false, 'Không tìm thấy bộ phim yêu cầu hoặc phim đã ngừng chiếu.', [], 404);
    }

    $movie['id']               = (int)$movie['id'];
    $movie['duration_minutes'] = (int)$movie['duration_minutes'];

    // Bước 2: Lấy danh sách các ngày có suất chiếu CHƯA QUA GIỜ (start_time > NOW()) của phim này
    $dateStmt = $pdo->prepare("
        SELECT
            DATE(start_time) AS show_date,
            COUNT(id) AS showtime_count
        FROM showtimes
        WHERE movie_id = :movie_id
          AND status = 'scheduled'
          AND start_time > NOW()
        GROUP BY DATE(start_time)
        ORDER BY show_date ASC
    ");
    $dateStmt->execute([':movie_id' => $movieId]);
    $availableDates = $dateStmt->fetchAll();

    sendJson(true, 'Tải thông tin chi tiết phim thành công.', [
        'movie'           => $movie,
        'available_dates' => $availableDates
    ]);
}

