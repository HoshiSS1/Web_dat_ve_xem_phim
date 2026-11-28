<?php
/**
 * ============================================================================
 * TÊN FILE: database/update_posters.php
 * MỤC ĐÍCH: Cập nhật danh sách 10 bộ phim hư cấu của rạp CineGo Đà Nẵng và
 *           gán đường dẫn ảnh poster (assets/img/posters/movie1.png ... movie10.png).
 * AI GỌI FILE NÀY: Sinh viên chạy trên trình duyệt (http://localhost:8080/cinego/database/update_posters.php)
 *                  hoặc chạy bằng PHP CLI (php database/update_posters.php).
 * ĐẦU VÀO: Kết nối PDO từ includes/db.php.
 * ĐẦU RA: Thông báo cập nhật CSDL thành công.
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
    $pdo->beginTransaction();

    // Danh sách 10 bộ phim hư cấu theo đúng thứ tự movie1.png -> movie10.png
    $moviesData = [
        [
            'id'               => 1,
            'title'            => 'Đêm Sao Rơi',
            'slug'             => 'dem-sao-roi',
            'genre'            => 'Giả tưởng',
            'duration_minutes' => 118,
            'director'         => 'Lê Hoàng Nam',
            'cast_members'     => 'Thanh Tú, Quốc Trường, Minh Dự',
            'age_rating'       => 'T13',
            'description'      => 'Cô gái trẻ đứng trên ngọn đồi lộng gió ngắm nhìn bầu trời đêm tím xanh đầy sao băng rơi. Mỗi vì sao vụt qua lại đánh thức những mảnh ký ức lấp lánh tưởng chừng đã tan biến trong gió.',
            'release_date'     => date('Y-m-d', strtotime('-10 days')),
            'status'           => 'now_showing',
        ],
        [
            'id'               => 2,
            'title'            => 'Mê Cung Gương',
            'slug'             => 'me-cung-guong',
            'genre'            => 'Kinh dị',
            'duration_minutes' => 105,
            'director'         => 'Trần Bảo Ngọc',
            'cast_members'     => 'Hoàng Yến, Quang Tuấn, Lan Phương',
            'age_rating'       => 'T16',
            'description'      => 'Lạc bước vào hành lang mê cung toàn những tấm gương cổ phản chiếu vô hạn, nhân vật chính bàng hoàng nhận ra một bóng hình phản chiếu của chính mình ở cuối hành lang đang quay mặt về hướng ngược lại.',
            'release_date'     => date('Y-m-d', strtotime('-7 days')),
            'status'           => 'now_showing',
        ],
        [
            'id'               => 3,
            'title'            => 'Biển Gọi',
            'slug'             => 'bien-goi',
            'genre'            => 'Tâm lý',
            'duration_minutes' => 112,
            'director'         => 'Phạm Gia Khánh',
            'cast_members'     => 'Hứa Vĩ Văn, Anh Tú, Phương Ly',
            'age_rating'       => 'P',
            'description'      => 'Giữa mặt biển lặng như gương lúc bình minh đỏ cam, một ông lão ngư dân lặng lẽ chèo chiếc thuyền nhỏ ra khơi, mang theo câu chuyện đời bình dị, cô đơn nhưng đầy thanh thản.',
            'release_date'     => date('Y-m-d', strtotime('-5 days')),
            'status'           => 'now_showing',
        ],
        [
            'id'               => 4,
            'title'            => 'Thám Tử Mèo',
            'slug'             => 'tham-tu-meo',
            'genre'            => 'Hoạt hình',
            'duration_minutes' => 95,
            'director'         => 'Đặng Minh Khôi',
            'cast_members'     => 'Lồng tiếng: Thành Lộc, Hữu Châu',
            'age_rating'       => 'P',
            'description'      => 'Chú mèo hoang thông minh đội mũ thám tử cầm kính lúp cùng cậu bé hàng xóm dấn thân vào cuộc điều tra những vụ mất tích đồ vật kỳ lạ tại khu phố nhỏ rực rỡ sắc màu.',
            'release_date'     => date('Y-m-d', strtotime('-3 days')),
            'status'           => 'now_showing',
        ],
        [
            'id'               => 5,
            'title'            => 'Hành Tinh Cuối Cùng',
            'slug'             => 'hanh-tinh-cuoi-cung',
            'genre'            => 'Khoa học viễn tưởng',
            'duration_minutes' => 132,
            'director'         => 'Vũ Khoa',
            'cast_members'     => 'Liên Bỉnh Phát, Kaity Nguyễn',
            'age_rating'       => 'T13',
            'description'      => 'Sau hành trình dài xuyên không gian sâu thẳm, người phi hành gia đơn độc đặt chân lên rìa đá tối, hướng mắt về hành tinh xanh lục phát sáng bí ẩn có thể là ngôi nhà mới của nhân loại.',
            'release_date'     => date('Y-m-d', strtotime('-2 days')),
            'status'           => 'now_showing',
        ],
        [
            'id'               => 6,
            'title'            => 'Mùa Hè Cũ',
            'slug'             => 'mua-he-cu',
            'genre'            => 'Tình cảm',
            'duration_minutes' => 104,
            'director'         => 'Nguyễn Nhật Trung',
            'cast_members'     => 'Tuấn Trần, Trúc Anh, Trần Nghĩa',
            'age_rating'       => 'K',
            'description'      => 'Ba người bạn thời niên thiếu ngồi bên hiên ngôi nhà gỗ ven biển ngắm hoàng hôn hồng cam rực rỡ, cùng ôn lại lời hẹn ước mùa hè năm ấy trước khi mỗi người bước sang một ngả đường riêng.',
            'release_date'     => date('Y-m-d'),
            'status'           => 'now_showing',
        ],
        [
            'id'               => 7,
            'title'            => 'Cổng Thời Gian',
            'slug'             => 'cong-thoi-gian',
            'genre'            => 'Phiêu lưu',
            'duration_minutes' => 126,
            'director'         => 'Victor Vũ Giả Định',
            'cast_members'     => 'Thuận Nguyễn, Tiểu Vy',
            'age_rating'       => 'T13',
            'description'      => 'Một cánh cổng đá cổ xưa bất ngờ phát sáng trên đỉnh núi, mở ra lối đi xuyên thời gian dẫn tới thành phố biển tương lai rực rỡ ánh đèn bên những cây cầu bắc qua dòng sông lớn.',
            'release_date'     => date('Y-m-d', strtotime('+2 days')),
            'status'           => 'now_showing',
        ],
        [
            'id'               => 8,
            'title'            => 'Rừng Thì Thầm',
            'slug'             => 'rung-thi-tham',
            'genre'            => 'Gia đình',
            'duration_minutes' => 98,
            'director'         => 'Trần Lý',
            'cast_members'     => 'Kiều Minh Tuấn, Diệu Nhi, Bé Bảo Ngọc',
            'age_rating'       => 'P',
            'description'      => 'Chuyến dã ngoại đưa cả gia đình lạc vào khu rừng nguyên sinh huyền diệu ngập tràn nấm phát sáng xanh ngọc và những linh hồn rừng nhỏ bé dễ thương luôn bảo vệ thiên nhiên.',
            'release_date'     => date('Y-m-d', strtotime('+7 days')),
            'status'           => 'coming_soon',
        ],
        [
            'id'               => 9,
            'title'            => 'Nhà Hát Ma',
            'slug'             => 'nha-hat-ma',
            'genre'            => 'Kinh dị',
            'duration_minutes' => 110,
            'director'         => 'Phan Gia Nhật Linh Giả Định',
            'cast_members'     => 'Quang Sự, Thúy Ngân',
            'age_rating'       => 'T18',
            'description'      => 'Bên trong nhà hát kịch bỏ hoang với tấm rèm nhung đỏ rách nát, một chùm đèn sân khấu duy nhất tự động bật sáng mỗi đêm, rọi thẳng vào chiếc ghế trống cùng bóng mờ bí ẩn phía sau.',
            'release_date'     => date('Y-m-d', strtotime('+10 days')),
            'status'           => 'coming_soon',
        ],
        [
            'id'               => 10,
            'title'            => 'Chuyến Tàu Đêm',
            'slug'             => 'chuyen-tau-dem',
            'genre'            => 'Trinh thám',
            'duration_minutes' => 115,
            'director'         => 'Lê Thanh Sơn Giả Định',
            'cast_members'     => 'Johnny Trí Nguyễn, Nhã Phương',
            'age_rating'       => 'T16',
            'description'      => 'Đoàn tàu tốc hành lao xuyên màn sương đêm dày đặc với những ô cửa sổ sáng vàng ấm áp. Ở toa cuối cùng, một bóng người bí ẩn lặng lẽ quan sát từng hành khách để truy tìm hung thủ.',
            'release_date'     => date('Y-m-d', strtotime('+14 days')),
            'status'           => 'coming_soon',
        ],
    ];

    // Bước 1: Thêm hoặc cập nhật thông tin 10 bộ phim (INSERT ... ON DUPLICATE KEY UPDATE)
    $upsertSql = "
        INSERT INTO movies (
            id, title, slug, genre, duration_minutes, director, cast_members,
            age_rating, description, poster_url, release_date, status
        ) VALUES (
            :id, :title, :slug, :genre, :duration_minutes, :director, :cast_members,
            :age_rating, :description, '', :release_date, :status
        )
        ON DUPLICATE KEY UPDATE
            title            = VALUES(title),
            slug             = VALUES(slug),
            genre            = VALUES(genre),
            duration_minutes = VALUES(duration_minutes),
            director         = VALUES(director),
            cast_members     = VALUES(cast_members),
            age_rating       = VALUES(age_rating),
            description      = VALUES(description),
            release_date     = VALUES(release_date),
            status           = VALUES(status)
    ";
    $stmtUpsert = $pdo->prepare($upsertSql);

    foreach ($moviesData as $m) {
        $stmtUpsert->execute([
            ':id'               => $m['id'],
            ':title'            => $m['title'],
            ':slug'             => $m['slug'],
            ':genre'            => $m['genre'],
            ':duration_minutes' => $m['duration_minutes'],
            ':director'         => $m['director'],
            ':cast_members'     => $m['cast_members'],
            ':age_rating'       => $m['age_rating'],
            ':description'      => $m['description'],
            ':release_date'     => $m['release_date'],
            ':status'           => $m['status'],
        ]);
    }

    // Bước 2: Chạy đúng câu lệnh SQL yêu cầu để cập nhật đường dẫn poster_url cho 10 phim
    $updatePosterSql = "
        UPDATE movies
        SET poster_url = CONCAT('assets/img/posters/movie', id, '.png')
        WHERE id BETWEEN 1 AND 10
    ";
    $pdo->exec($updatePosterSql);

    $pdo->commit();

    if (PHP_SAPI === 'cli') {
        echo "OK: Đã cập nhật thành công 10 bộ phim và đường dẫn poster (assets/img/posters/movie1.png -> movie10.png).\n";
    } else {
        sendJson(true, 'Đã cập nhật 10 bộ phim và đường dẫn poster thành công!', [
            'sql_executed' => "UPDATE movies SET poster_url = CONCAT('assets/img/posters/movie', id, '.png') WHERE id BETWEEN 1 AND 10;"
        ]);
    }
} catch (Throwable $e) {
    if (isset($pdo) && $pdo->inTransaction()) {
        $pdo->rollBack();
    }
    error_log('[CineGo UpdatePosters] ' . $e->getMessage());
    if (PHP_SAPI === 'cli') {
        fwrite(STDERR, "Lỗi cập nhật poster.\n");
        exit(1);
    }
    sendJson(false, 'Lỗi cập nhật danh sách poster trong CSDL.', [], 500);
}
