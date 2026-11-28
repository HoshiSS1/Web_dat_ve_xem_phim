<?php
/**
 * ============================================================================
 * TÊN FILE: api/admin/movies.php
 * MỤC ĐÍCH: API Quản trị Phim (Thêm mới, Cập nhật, Xóa, Lấy danh sách phim)
 *           tích hợp tính năng Upload ảnh Poster có kiểm tra định dạng thực tế
 *           (MIME type) và kích thước file (tối đa 2MB).
 * AI GỌI FILE NÀY: Giao diện quản trị admin/index.html (admin/admin.js).
 * ĐẦU VÀO:
 *   - GET  ?action=list
 *   - POST ?action=save   (Hỗ trợ cả multipart/form-data có file poster_file và JSON)
 *   - POST ?action=delete (JSON body: {"id": 1})
 * ĐẦU RA: JSON chuẩn {"success": true/false, "message": "...", "data": {...}}
 * ============================================================================
 */

declare(strict_types=1);

require_once __DIR__ . '/../../includes/auth.php';

// Bước bảo mật bắt buộc: Kiểm tra quyền Quản trị viên (role === 'admin') ở phía Server!
requireAdmin();

$action = $_GET['action'] ?? 'list';

try {
    switch ($action) {
        case 'list':
            handleAdminListMovies();
            break;

        case 'save':
            handleAdminSaveMovie();
            break;

        case 'delete':
            handleAdminDeleteMovie();
            break;

        default:
            sendJson(false, 'Hành động (action) không hợp lệ trong api/admin/movies.php.', [], 400);
    }
} catch (PDOException $pdoEx) {
    if (getDB()->inTransaction()) {
        getDB()->rollBack();
    }
    error_log('[CineGo Admin Movies PDO] ' . $pdoEx->getMessage());
    sendJson(false, 'Lỗi cơ sở dữ liệu khi quản lý phim.', [], 500);
} catch (Throwable $ex) {
    error_log('[CineGo Admin Movies] ' . $ex->getMessage());
    sendJson(false, 'Đã xảy ra lỗi hệ thống khi xử lý quản lý phim.', [], 500);
}

/**
 * Tạo chuỗi slug không dấu từ tên phim tiếng Việt
 *
 * @param string $text Chuỗi tiếng Việt
 * @return string Chuỗi slug (VD: "mat-ma-cau-rong")
 */
function createVietnameseSlug(string $text): string
{
    $search = [
        '#(à|á|ạ|ả|ã|â|ầ|ấ|ậ|ẩ|ẫ|ă|ằ|ắ|ặ|ẳ|ẵ)#u',
        '#(è|é|ẹ|ẻ|ẽ|ê|ề|ế|ệ|ể|ễ)#u',
        '#(ì|í|ị|ỉ|ĩ)#u',
        '#(ò|ó|ọ|ỏ|õ|ô|ồ|ố|ộ|ổ|ỗ|ơ|ờ|ớ|ợ|ở|ỡ)#u',
        '#(ù|ú|ụ|ủ|ũ|ư|ừ|ứ|ự|ử|ữ)#u',
        '#(ỳ|ý|ỵ|ỷ|ỹ)#u',
        '#(đ)#u',
    ];
    $replace = ['a', 'e', 'i', 'o', 'u', 'y', 'd'];
    $str = mb_strtolower(trim($text), 'UTF-8');
    $str = preg_replace($search, $replace, $str);
    $str = preg_replace('/[^a-z0-9\s-]/', '', (string)$str);
    $str = preg_replace('/[\s-]+/', '-', (string)$str);
    return trim((string)$str, '-') ?: ('movie-' . time());
}

/**
 * Kiểm tra và lưu file ảnh Poster được upload lên từ Form Quản trị
 *
 * @param array $fileInfo Mảng $_FILES['poster_file']
 * @return string Đường dẫn ảnh tương đối để lưu vào CSDL (VD: 'assets/images/posters/poster_...jpg')
 */
function handlePosterUpload(array $fileInfo): string
{
    // Bước 1: Kiểm tra mã lỗi upload của PHP
    if (($fileInfo['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_OK) {
        sendJson(false, 'Tải file poster lên máy chủ thất bại (Mã lỗi: ' . ($fileInfo['error'] ?? -1) . ').', [], 400);
    }

    // Bước 2: Kiểm tra kích thước file (Giới hạn tối đa 2MB = 2 * 1024 * 1024 bytes)
    // Tại sao làm vậy: Chống người dùng tải ảnh quá nặng làm đầy ổ cứng máy chủ hoặc treo trình duyệt.
    $maxSizeBytes = 2 * 1024 * 1024;
    if (($fileInfo['size'] ?? 0) > $maxSizeBytes || ($fileInfo['size'] ?? 0) <= 0) {
        sendJson(false, 'Kích thước ảnh Poster không hợp lệ (Tối đa cho phép 2MB).', [], 422);
    }

    // Bước 3: Kiểm tra định dạng thực sự của file bằng finfo (Đọc chữ ký byte của file - Magic Bytes)
    // Tại sao làm vậy: Nếu chỉ kiểm tra đuôi file (.jpg) hoặc $_FILES['type'], kẻ tấn công có thể
    // đổi tên file mã độc "shell.php" thành "shell.jpg" để tải lên máy chủ!
    $tmpPath = (string)$fileInfo['tmp_name'];
    $finfo = new finfo(FILEINFO_MIME_TYPE);
    $realMimeType = $finfo->file($tmpPath);

    $allowedMimeMap = [
        'image/jpeg' => 'jpg',
        'image/png'  => 'png',
        'image/webp' => 'webp',
    ];

    if (!isset($allowedMimeMap[$realMimeType])) {
        sendJson(false, 'Định dạng file không được hỗ trợ! Chỉ chấp nhận ảnh JPG, PNG hoặc WEBP.', [], 422);
    }

    // Bước 4: Tạo tên file ngẫu nhiên an toàn và di chuyển vào thư mục public/assets/images/posters/
    $extension = $allowedMimeMap[$realMimeType];
    $newFileName = sprintf('poster_%s_%s.%s', date('YmdHis'), bin2hex(random_bytes(4)), $extension);
    $uploadDir = __DIR__ . '/../../public/assets/images/posters';

    if (!is_dir($uploadDir)) {
        mkdir($uploadDir, 0755, true);
    }

    $destinationPath = $uploadDir . '/' . $newFileName;
    if (!move_uploaded_file($tmpPath, $destinationPath)) {
        sendJson(false, 'Không thể lưu file ảnh Poster vào thư mục máy chủ.', [], 500);
    }

    return 'assets/images/posters/' . $newFileName;
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 1: Lấy toàn bộ danh sách phim cho Admin (Kể cả phim ngừng chiếu 'ended')
 * Endpoint: GET /api/admin/movies.php?action=list
 * ----------------------------------------------------------------------------
 */
function handleAdminListMovies(): void
{
    requireMethod('GET');
    $pdo = getDB();

    $stmt = $pdo->query("
        SELECT
            m.*,
            COUNT(st.id) AS total_showtimes
        FROM movies m
        LEFT JOIN showtimes st ON st.movie_id = m.id
        GROUP BY m.id
        ORDER BY m.id DESC
    ");
    $movies = $stmt->fetchAll();

    foreach ($movies as &$m) {
        $m['id']               = (int)$m['id'];
        $m['duration_minutes'] = (int)$m['duration_minutes'];
        $m['total_showtimes']  = (int)$m['total_showtimes'];
    }
    unset($m);

    sendJson(true, 'Tải danh sách phim quản trị thành công.', [
        'movies' => $movies
    ]);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 2: Thêm mới hoặc Cập nhật thông tin phim (Có hỗ trợ Upload Poster)
 * Endpoint: POST /api/admin/movies.php?action=save
 * ----------------------------------------------------------------------------
 */
function handleAdminSaveMovie(): void
{
    requireMethod('POST');

    $input = getJsonInput();
    verifyCsrfToken($input);

    $id              = (int)($input['id'] ?? 0);
    $title           = cleanInput($input['title'] ?? '');
    $genre           = cleanInput($input['genre'] ?? '');
    $durationMinutes = (int)($input['duration_minutes'] ?? 0);
    $director        = cleanInput($input['director'] ?? 'Đang cập nhật');
    $castMembers     = cleanInput($input['cast_members'] ?? 'Đang cập nhật');
    $ageRating       = cleanInput($input['age_rating'] ?? 'P');
    $description     = cleanInput($input['description'] ?? '');
    $posterUrlInput  = cleanInput($input['poster_url'] ?? '');
    $trailerUrl      = cleanInput($input['trailer_url'] ?? '');
    $releaseDate     = cleanInput($input['release_date'] ?? date('Y-m-d'));
    $status          = cleanInput($input['status'] ?? 'now_showing');

    // Kiểm tra dữ liệu đầu vào ở phía Server
    if (mb_strlen($title) < 2 || mb_strlen($title) > 200) {
        sendJson(false, 'Tên bộ phim phải có độ dài từ 2 đến 200 ký tự.', [], 422);
    }
    if ($genre === '') {
        sendJson(false, 'Vui lòng nhập thể loại phim.', [], 422);
    }
    if ($durationMinutes < 30 || $durationMinutes > 360) {
        sendJson(false, 'Thời lượng phim phải từ 30 đến 360 phút.', [], 422);
    }
    if (!in_array($ageRating, ['P', 'K', 'T13', 'T16', 'T18'], true)) {
        sendJson(false, 'Phân loại độ tuổi không hợp lệ.', [], 422);
    }
    if (!in_array($status, ['now_showing', 'coming_soon', 'ended'], true)) {
        sendJson(false, 'Trạng thái phim không hợp lệ.', [], 422);
    }
    if ($description === '') {
        sendJson(false, 'Vui lòng nhập mô tả nội dung phim.', [], 422);
    }
    if ($trailerUrl !== '' && (!filter_var($trailerUrl, FILTER_VALIDATE_URL) || !preg_match('#^https?://#i', $trailerUrl))) {
        sendJson(false, 'Link Trailer không hợp lệ (chỉ chấp nhận URL bắt đầu bằng http:// hoặc https://).', [], 422);
    }
    if ($posterUrlInput !== '') {
        $isHttpPoster  = filter_var($posterUrlInput, FILTER_VALIDATE_URL) && preg_match('#^https?://#i', $posterUrlInput);
        $isLocalPoster = !str_contains($posterUrlInput, '..') && (bool)preg_match('#^assets/[a-zA-Z0-9_./-]+$#', ltrim($posterUrlInput, '/'));
        if (!$isHttpPoster && !$isLocalPoster) {
            sendJson(false, 'Đường dẫn ảnh Poster chỉ chấp nhận đường dẫn nội bộ (assets/...) hoặc URL http(s):// hợp lệ.', [], 422);
        }
    }

    // Xử lý ảnh Poster: Nếu người dùng chọn tải file ảnh mới lên thì ưu tiên xử lý file
    $finalPosterUrl = $posterUrlInput;
    if (isset($_FILES['poster_file']) && ($_FILES['poster_file']['error'] ?? UPLOAD_ERR_NO_FILE) !== UPLOAD_ERR_NO_FILE) {
        $finalPosterUrl = handlePosterUpload($_FILES['poster_file']);
    }

    $pdo = getDB();

    if ($id > 0) {
        // Trường hợp CẬP NHẬT phim hiện có
        // Lấy poster_url và trailer_url cũ trong CSDL nếu người dùng không tải/nhập mới
        $oldStmt = $pdo->prepare('SELECT poster_url, trailer_url FROM movies WHERE id = :id LIMIT 1');
        $oldStmt->execute([':id' => $id]);
        $oldMovie = $oldStmt->fetch() ?: [];

        if ($finalPosterUrl === '') {
            $finalPosterUrl = (string)($oldMovie['poster_url'] ?? 'https://placehold.co/400x600/1e293b/f59e0b?text=CineGo');
        }
        if ($trailerUrl === '' && !array_key_exists('trailer_url', $input)) {
            $trailerUrl = (string)($oldMovie['trailer_url'] ?? '');
        }

        $stmt = $pdo->prepare("
            UPDATE movies
            SET title            = :title,
                genre            = :genre,
                duration_minutes = :duration_minutes,
                director         = :director,
                cast_members     = :cast_members,
                age_rating       = :age_rating,
                description      = :description,
                poster_url       = :poster_url,
                trailer_url      = :trailer_url,
                release_date     = :release_date,
                status           = :status
            WHERE id = :id
        ");
        $stmt->execute([
            ':title'            => $title,
            ':genre'            => $genre,
            ':duration_minutes' => $durationMinutes,
            ':director'         => $director ?: 'Đang cập nhật',
            ':cast_members'     => $castMembers ?: 'Đang cập nhật',
            ':age_rating'       => $ageRating,
            ':description'      => $description,
            ':poster_url'       => $finalPosterUrl,
            ':trailer_url'      => $trailerUrl ?: null,
            ':release_date'     => $releaseDate,
            ':status'           => $status,
            ':id'               => $id,
        ]);

        sendJson(true, "Đã cập nhật thông tin phim \"{$title}\" thành công!", ['movie_id' => $id]);
    }

    // Trường hợp THÊM MỚI phim
    if ($finalPosterUrl === '') {
        $finalPosterUrl = 'https://placehold.co/400x600/0f172a/f59e0b?text=' . rawurlencode($title);
    }

    $slug = createVietnameseSlug($title) . '-' . substr(bin2hex(random_bytes(2)), 0, 4);

    $stmt = $pdo->prepare("
        INSERT INTO movies (
            title, slug, genre, duration_minutes, director,
            cast_members, age_rating, description, poster_url,
            trailer_url, release_date, status
        ) VALUES (
            :title, :slug, :genre, :duration_minutes, :director,
            :cast_members, :age_rating, :description, :poster_url,
            :trailer_url, :release_date, :status
        )
    ");
    $stmt->execute([
        ':title'            => $title,
        ':slug'             => $slug,
        ':genre'            => $genre,
        ':duration_minutes' => $durationMinutes,
        ':director'         => $director ?: 'Đang cập nhật',
        ':cast_members'     => $castMembers ?: 'Đang cập nhật',
        ':age_rating'       => $ageRating,
        ':description'      => $description,
        ':poster_url'       => $finalPosterUrl,
        ':trailer_url'      => $trailerUrl ?: null,
        ':release_date'     => $releaseDate,
        ':status'           => $status,
    ]);

    $newId = (int)$pdo->lastInsertId();
    sendJson(true, "Đã thêm bộ phim mới \"{$title}\" thành công!", ['movie_id' => $newId], 201);
}

/**
 * ----------------------------------------------------------------------------
 * HÀM 3: Xóa bộ phim (Chỉ cho phép xóa nếu chưa có vé đã bán thuộc phim đó)
 * Endpoint: POST /api/admin/movies.php?action=delete
 * ----------------------------------------------------------------------------
 */
function handleAdminDeleteMovie(): void
{
    requireMethod('POST');

    $input = getJsonInput();
    verifyCsrfToken($input);

    $id = (int)($input['id'] ?? 0);
    if ($id <= 0) {
        sendJson(false, 'Mã phim không hợp lệ.', [], 400);
    }

    $pdo = getDB();

    // Kiểm tra xem phim này đã có đơn đặt vé nào chưa
    $checkBooked = $pdo->prepare("
        SELECT COUNT(b.id)
        FROM bookings b
        INNER JOIN showtimes st ON st.id = b.showtime_id
        WHERE st.movie_id = :movie_id
    ");
    $checkBooked->execute([':movie_id' => $id]);

    if ((int)$checkBooked->fetchColumn() > 0) {
        // Nếu đã có lịch sử vé bán thì chuyển sang 'ended' và hủy các suất chiếu tương lai chưa bán vé
        $pdo->beginTransaction();
        $pdo->prepare("UPDATE movies SET status = 'ended' WHERE id = :id")->execute([':id' => $id]);
        $pdo->prepare("
            UPDATE showtimes st
            SET st.status = 'cancelled'
            WHERE st.movie_id = :movie_id
              AND st.start_time > NOW()
              AND NOT EXISTS (SELECT 1 FROM bookings b WHERE b.showtime_id = st.id AND b.status = 'paid')
        ")->execute([':movie_id' => $id]);
        $pdo->commit();
        sendJson(true, 'Phim này đã có lịch sử bán vé nên được chuyển sang trạng thái "Ngừng chiếu" và đã đóng các suất chiếu sắp tới chưa bán vé.');
    }

    $delStmt = $pdo->prepare('DELETE FROM movies WHERE id = :id');
    $delStmt->execute([':id' => $id]);

    sendJson(true, 'Đã xóa bộ phim khỏi hệ thống thành công.');
}

