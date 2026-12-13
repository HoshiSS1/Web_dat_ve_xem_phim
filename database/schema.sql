-- database/schema.sql

SET NAMES utf8mb4;

-- Tạo CSDL nếu chưa tồn tại và thiết lập bảng mã tiếng Việt đầy đủ (utf8mb4)
CREATE DATABASE IF NOT EXISTS cinego
    CHARACTER SET utf8mb4
    COLLATE utf8mb4_unicode_ci;

USE cinego;

-- Xóa các bảng theo thứ tự ngược khóa ngoại (nếu chạy lại file schema)
SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS contact_messages;
DROP TABLE IF EXISTS booking_seats;
DROP TABLE IF EXISTS bookings;
DROP TABLE IF EXISTS seat_holds;
DROP TABLE IF EXISTS price_rules;
DROP TABLE IF EXISTS showtimes;
DROP TABLE IF EXISTS seats;
DROP TABLE IF EXISTS rooms;
DROP TABLE IF EXISTS movies;
DROP TABLE IF EXISTS users;
SET FOREIGN_KEY_CHECKS = 1;

-- Bảng tài khoản người dùng
CREATE TABLE users (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Mã định danh người dùng (Khóa chính)',
    full_name VARCHAR(100) NOT NULL COMMENT 'Họ và tên người dùng',
    email VARCHAR(150) NOT NULL COMMENT 'Địa chỉ email dùng để đăng nhập (Duy nhất)',
    phone VARCHAR(20) NOT NULL COMMENT 'Số điện thoại liên hệ nhận vé',
    avatar_url VARCHAR(255) DEFAULT NULL COMMENT 'Đường dẫn ảnh đại diện',
    password_hash VARCHAR(255) NOT NULL COMMENT 'Mật khẩu đã băm bằng hàm password_hash() của PHP',
    role ENUM('member', 'admin') NOT NULL DEFAULT 'member' COMMENT 'Vai trò: member (thành viên), admin (quản trị viên)',
    is_active TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'Trạng thái tài khoản: 1 = hoạt động, 0 = bị khóa',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm tạo tài khoản',
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Thời điểm cập nhật gần nhất',
    UNIQUE KEY uq_users_email (email),
    INDEX idx_users_role (role)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bảng tài khoản người dùng';

-- Bảng thông tin phim
CREATE TABLE movies (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Mã phim (Khóa chính)',
    title VARCHAR(200) NOT NULL COMMENT 'Tên bộ phim',
    slug VARCHAR(220) NOT NULL COMMENT 'Đường dẫn thân thiện (không dấu, cách nhau bởi dấu gạch ngang)',
    genre VARCHAR(100) NOT NULL COMMENT 'Thể loại phim (VD: Hành động, Giả tưởng, Tình cảm)',
    duration_minutes SMALLINT UNSIGNED NOT NULL COMMENT 'Thời lượng phim tính bằng phút (VD: 120)',
    director VARCHAR(100) NOT NULL DEFAULT 'Đang cập nhật' COMMENT 'Tên đạo diễn',
    cast_members VARCHAR(255) NOT NULL DEFAULT 'Đang cập nhật' COMMENT 'Danh sách diễn viên chính',
    age_rating ENUM('P', 'K', 'T13', 'T16', 'T18') NOT NULL DEFAULT 'P' COMMENT 'Phân loại độ tuổi (P: Mọi lứa tuổi, T13/T16/T18: Từ 13/16/18 tuổi)',
    description TEXT NOT NULL COMMENT 'Tóm tắt nội dung phim',
    poster_url VARCHAR(255) NOT NULL COMMENT 'Đường dẫn ảnh poster phim',
    trailer_url VARCHAR(255) DEFAULT NULL COMMENT 'Đường dẫn video trailer (nếu có)',
    release_date DATE NOT NULL COMMENT 'Ngày khởi chiếu chính thức',
    status ENUM('now_showing', 'coming_soon', 'ended') NOT NULL DEFAULT 'now_showing' COMMENT 'Trạng thái: đang chiếu, sắp chiếu, ngừng chiếu',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm thêm phim',
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP COMMENT 'Thời điểm cập nhật phim',
    UNIQUE KEY uq_movies_slug (slug),
    INDEX idx_movies_status_release (status, release_date)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bảng thông tin phim';

-- Bảng phòng chiếu
CREATE TABLE rooms (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Mã phòng chiếu (Khóa chính)',
    name VARCHAR(50) NOT NULL COMMENT 'Tên phòng chiếu (VD: Phòng 01 - Hàn Giang)',
    total_rows TINYINT UNSIGNED NOT NULL COMMENT 'Tổng số hàng ghế (VD: 6 hàng từ A đến F)',
    total_cols TINYINT UNSIGNED NOT NULL COMMENT 'Tổng số ghế mỗi hàng (VD: 8 cột từ 1 đến 8)',
    screen_type VARCHAR(50) NOT NULL DEFAULT '2D Tiêu chuẩn' COMMENT 'Loại phòng chiếu (2D Tiêu chuẩn, 2D Màn hình lớn, Phòng chiếu VIP)',
    status ENUM('active', 'maintenance') NOT NULL DEFAULT 'active' COMMENT 'Trạng thái phòng: active (hoạt động), maintenance (bảo trì)',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY uq_rooms_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bảng danh sách phòng chiếu';

-- Bảng sơ đồ ghế theo phòng chiếu
CREATE TABLE seats (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Mã ghế vật lý (Khóa chính)',
    room_id INT UNSIGNED NOT NULL COMMENT 'Thuộc phòng chiếu nào (Khóa ngoại tới rooms.id)',
    seat_row CHAR(1) NOT NULL COMMENT 'Chữ cái hàng ghế (A, B, C, D, E, F)',
    seat_col TINYINT UNSIGNED NOT NULL COMMENT 'Số thứ tự cột ghế (1, 2, 3...)',
    seat_code VARCHAR(5) NOT NULL COMMENT 'Mã hiển thị trên sơ đồ ghế (VD: A1, C5, F2)',
    seat_type ENUM('standard', 'vip', 'couple') NOT NULL DEFAULT 'standard' COMMENT 'Loại ghế: standard (thường), vip (VIP), couple (ghế đôi)',
    is_active TINYINT(1) NOT NULL DEFAULT 1 COMMENT 'Trạng thái ghế vật lý: 1 = sử dụng tốt, 0 = ghế hỏng',
    UNIQUE KEY uq_room_seat_position (room_id, seat_row, seat_col),
    UNIQUE KEY uq_room_seat_code (room_id, seat_code),
    INDEX idx_seats_room_type (room_id, seat_type),
    CONSTRAINT fk_seats_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bảng sơ đồ ghế trong từng phòng chiếu';

-- Bảng lịch suất chiếu
CREATE TABLE showtimes (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Mã suất chiếu (Khóa chính)',
    movie_id INT UNSIGNED NOT NULL COMMENT 'Mã phim được chiếu (Khóa ngoại tới movies.id)',
    room_id INT UNSIGNED NOT NULL COMMENT 'Mã phòng chiếu (Khóa ngoại tới rooms.id)',
    start_time DATETIME NOT NULL COMMENT 'Thời điểm bắt đầu suất chiếu (Dùng để ẩn suất đã qua và tính khung giờ)',
    end_time DATETIME NOT NULL COMMENT 'Thời điểm kết thúc dự kiến (Dùng để kiểm tra trùng lịch phòng chiếu)',
    base_price DECIMAL(10, 2) NOT NULL DEFAULT 65000.00 COMMENT 'Giá vé cơ sở tham chiếu (VNĐ)',
    status ENUM('scheduled', 'cancelled') NOT NULL DEFAULT 'scheduled' COMMENT 'Trạng thái suất chiếu: scheduled (lên lịch), cancelled (hủy)',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    INDEX idx_showtimes_movie_start (movie_id, start_time),
    INDEX idx_showtimes_room_start (room_id, start_time),
    INDEX idx_showtimes_start_status (start_time, status),
    CONSTRAINT fk_showtimes_movie FOREIGN KEY (movie_id) REFERENCES movies(id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_showtimes_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bảng lịch suất chiếu';

-- Bảng cấu hình giá vé theo loại ghế và khung giờ
CREATE TABLE price_rules (
    id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Mã quy tắc giá (Khóa chính)',
    seat_type ENUM('standard', 'vip', 'couple') NOT NULL COMMENT 'Loại ghế áp dụng: thường, VIP, đôi',
    time_slot ENUM('morning', 'afternoon', 'evening', 'weekend') NOT NULL COMMENT 'Khung giờ: morning (<12h), afternoon (12h-17h), evening (>=17h ngày thường), weekend (T7, CN)',
    price DECIMAL(10, 2) NOT NULL COMMENT 'Giá vé áp dụng (VNĐ)',
    description VARCHAR(150) NOT NULL COMMENT 'Mô tả quy tắc giá để hiển thị cho Admin',
    updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    UNIQUE KEY uq_price_seat_slot (seat_type, time_slot)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bảng cấu hình giá vé theo loại ghế và khung giờ';

-- Bảng giữ ghế tạm thời (5 phút)
CREATE TABLE seat_holds (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Mã bản ghi giữ ghế (Khóa chính)',
    showtime_id INT UNSIGNED NOT NULL COMMENT 'Suất chiếu đang giữ ghế (Khóa ngoại tới showtimes.id)',
    seat_id INT UNSIGNED NOT NULL COMMENT 'Ghế đang được giữ (Khóa ngoại tới seats.id)',
    user_id INT UNSIGNED NOT NULL COMMENT 'Thành viên đang giữ ghế (Khóa ngoại tới users.id)',
    held_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm bắt đầu giữ ghế',
    expires_at DATETIME NOT NULL COMMENT 'Thời điểm hết hạn giữ ghế (held_at + 5 phút)',
    -- Ràng buộc UNIQUE: Trong 1 suất chiếu, mỗi ghế chỉ có tối đa 1 bản ghi giữ tạm tại một thời điểm
    UNIQUE KEY uq_hold_showtime_seat (showtime_id, seat_id),
    INDEX idx_seat_holds_expires (expires_at),
    INDEX idx_seat_holds_user (user_id, showtime_id),
    CONSTRAINT fk_holds_showtime FOREIGN KEY (showtime_id) REFERENCES showtimes(id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_holds_seat FOREIGN KEY (seat_id) REFERENCES seats(id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_holds_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bảng giữ ghế tạm thời 5 phút';

-- Bảng đơn đặt vé
CREATE TABLE bookings (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Mã đơn đặt vé (Khóa chính)',
    booking_code VARCHAR(20) NOT NULL COMMENT 'Mã vé hiển thị cho khách (VD: CG-20261101-A8F2)',
    user_id INT UNSIGNED NOT NULL COMMENT 'Thành viên đặt vé (Khóa ngoại tới users.id)',
    showtime_id INT UNSIGNED NOT NULL COMMENT 'Suất chiếu của vé (Khóa ngoại tới showtimes.id)',
    seat_snapshot VARCHAR(255) NOT NULL COMMENT 'Danh sách mã ghế lưu vết (VD: "C4, C5") để khi hủy vé vẫn xem lại được ghế đã từng đặt',
    total_amount DECIMAL(12, 2) NOT NULL COMMENT 'Tổng tiền thanh toán của đơn đặt vé (VNĐ)',
    payment_method VARCHAR(50) NOT NULL DEFAULT 'SIMULATED_QR' COMMENT 'Phương thức thanh toán mô phỏng',
    status ENUM('paid', 'cancelled') NOT NULL DEFAULT 'paid' COMMENT 'Trạng thái vé: paid (đã thanh toán), cancelled (đã hủy)',
    booked_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm đặt vé thành công',
    cancelled_at DATETIME DEFAULT NULL COMMENT 'Thời điểm hủy vé (nếu có)',
    UNIQUE KEY uq_bookings_code (booking_code),
    INDEX idx_bookings_user_status (user_id, status),
    INDEX idx_bookings_showtime_status (showtime_id, status),
    INDEX idx_bookings_booked_at (booked_at),
    CONSTRAINT fk_bookings_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_bookings_showtime FOREIGN KEY (showtime_id) REFERENCES showtimes(id) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bảng đơn đặt vé của thành viên';

-- Bảng chi tiết ghế đã đặt
CREATE TABLE booking_seats (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Mã chi tiết ghế đặt (Khóa chính)',
    booking_id BIGINT UNSIGNED NOT NULL COMMENT 'Thuộc đơn đặt vé nào (Khóa ngoại tới bookings.id)',
    showtime_id INT UNSIGNED NOT NULL COMMENT 'Thuộc suất chiếu nào (Dùng để tạo UNIQUE chống đặt trùng ghế)',
    seat_id INT UNSIGNED NOT NULL COMMENT 'Ghế nào được đặt (Khóa ngoại tới seats.id)',
    unit_price DECIMAL(10, 2) NOT NULL COMMENT 'Giá tiền của ghế này tại thời điểm đặt (VNĐ)',
    -- RÀNG BUỘC QUAN TRỌNG NHẤT: Chống đặt trùng 1 ghế trong cùng 1 suất chiếu
    UNIQUE KEY uq_booked_showtime_seat (showtime_id, seat_id),
    INDEX idx_booking_seats_booking (booking_id),
    CONSTRAINT fk_bs_booking FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT fk_bs_showtime FOREIGN KEY (showtime_id) REFERENCES showtimes(id) ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT fk_bs_seat FOREIGN KEY (seat_id) REFERENCES seats(id) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bảng chi tiết ghế đã bán (Có UNIQUE chống đặt trùng)';

-- Bảng góp ý và liên hệ
CREATE TABLE contact_messages (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY COMMENT 'Mã góp ý liên hệ (Khóa chính)',
    user_id INT UNSIGNED DEFAULT NULL COMMENT 'Mã thành viên gửi góp ý (NULL nếu là khách vãng lai)',
    full_name VARCHAR(100) NOT NULL COMMENT 'Họ và tên người gửi',
    contact_info VARCHAR(150) NOT NULL COMMENT 'Email hoặc số điện thoại liên hệ',
    message TEXT NOT NULL COMMENT 'Nội dung góp ý hoặc yêu cầu hỗ trợ',
    status ENUM('new', 'resolved') NOT NULL DEFAULT 'new' COMMENT 'Trạng thái xử lý: new (mới), resolved (đã xử lý)',
    created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT 'Thời điểm gửi góp ý',
    INDEX idx_contact_status_created (status, created_at),
    CONSTRAINT fk_contact_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='Bảng lưu góp ý và liên hệ của khách hàng';

