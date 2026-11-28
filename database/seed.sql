-- ============================================================================
-- TÊN FILE: database/seed.sql
-- MỤC ĐÍCH: Nạp dữ liệu mẫu ban đầu cho CSDL "cinego" (Tài khoản, Phim hư cấu,
--           Phòng chiếu, Sơ đồ ghế, Bảng giá, Suất chiếu 7 ngày tới, Vé mẫu).
-- AI GỌI FILE NÀY: Lập trình viên chạy file này sau khi đã chạy schema.sql.
-- ĐẦU VÀO: CSDL "cinego" đã có sẵn cấu trúc bảng từ schema.sql.
-- ĐẦU RA: Dữ liệu mẫu đầy đủ để kiểm thử mọi chức năng của hệ thống.
-- ============================================================================

USE cinego;

-- Làm sạch dữ liệu cũ trước khi nạp mới
-- (Dùng DELETE theo thứ tự bảng con -> bảng cha + reset AUTO_INCREMENT thay vì TRUNCATE
--  để tránh lỗi #1701 trên phpMyAdmin khi tùy chọn "Enable foreign key checks" đang bật)
SET FOREIGN_KEY_CHECKS = 0;
DELETE FROM booking_seats;
DELETE FROM bookings;
DELETE FROM seat_holds;
DELETE FROM price_rules;
DELETE FROM showtimes;
DELETE FROM seats;
DELETE FROM rooms;
DELETE FROM movies;
DELETE FROM users;

ALTER TABLE booking_seats AUTO_INCREMENT = 1;
ALTER TABLE bookings      AUTO_INCREMENT = 1;
ALTER TABLE seat_holds    AUTO_INCREMENT = 1;
ALTER TABLE price_rules   AUTO_INCREMENT = 1;
ALTER TABLE showtimes     AUTO_INCREMENT = 1;
ALTER TABLE seats         AUTO_INCREMENT = 1;
ALTER TABLE rooms         AUTO_INCREMENT = 1;
ALTER TABLE movies        AUTO_INCREMENT = 1;
ALTER TABLE users         AUTO_INCREMENT = 1;
SET FOREIGN_KEY_CHECKS = 1;

-- ============================================================================
-- 1. DỮ LIỆU BẢNG users (1 Admin + 2 Thành viên)
--    Mật khẩu chung cho cả 3 tài khoản là: 123456
--    Chuỗi băm bên dưới được tạo bởi password_hash('123456', PASSWORD_DEFAULT)
-- ============================================================================
INSERT INTO users (id, full_name, email, phone, password_hash, role, is_active) VALUES
(1, 'Quản Trị Viên CineGo', 'admin@cinego.vn', '0905000111', '$2y$10$OKywlpnXrRnG/6h4ufK0OOWAVhbMwd2ed9V/Zs9nCcDRREbZ1UJii', 'admin', 1),
(2, 'Nguyễn Minh Hưng', 'minhhung@cinego.vn', '0905123456', '$2y$10$OKywlpnXrRnG/6h4ufK0OOWAVhbMwd2ed9V/Zs9nCcDRREbZ1UJii', 'member', 1),
(3, 'Trần Gia Huy', 'giahuy@cinego.vn', '0905654321', '$2y$10$OKywlpnXrRnG/6h4ufK0OOWAVhbMwd2ed9V/Zs9nCcDRREbZ1UJii', 'member', 1);

-- ============================================================================
-- 2. DỮ LIỆU BẢNG movies (10 bộ phim hư cấu: 7 đang chiếu + 3 sắp chiếu)
--    Poster tự tạo không chữ, lưu tại assets/img/posters/movie1.png ... movie10.png
-- ============================================================================
INSERT INTO movies (id, title, slug, genre, duration_minutes, director, cast_members, age_rating, description, poster_url, trailer_url, release_date, status) VALUES
(1, 'Đêm Sao Rơi', 'dem-sao-roi', 'Giả tưởng', 118, 'Lê Hoàng Nam', 'Thanh Tú, Quốc Trường, Minh Dự', 'T13',
 'Cô gái trẻ đứng trên ngọn đồi lộng gió ngắm nhìn bầu trời đêm tím xanh đầy sao băng rơi. Mỗi vì sao vụt qua lại đánh thức những mảnh ký ức lấp lánh tưởng chừng đã tan biến trong gió.',
 'assets/img/posters/movie1.png', NULL, DATE_SUB(CURDATE(), INTERVAL 10 DAY), 'now_showing'),

(2, 'Mê Cung Gương', 'me-cung-guong', 'Kinh dị', 105, 'Trần Bảo Ngọc', 'Hoàng Yến, Quang Tuấn, Lan Phương', 'T16',
 'Lạc bước vào hành lang mê cung toàn những tấm gương cổ phản chiếu vô hạn, nhân vật chính bàng hoàng nhận ra một bóng hình phản chiếu của chính mình ở cuối hành lang đang quay mặt về hướng ngược lại.',
 'assets/img/posters/movie2.png', NULL, DATE_SUB(CURDATE(), INTERVAL 7 DAY), 'now_showing'),

(3, 'Biển Gọi', 'bien-goi', 'Tâm lý', 112, 'Phạm Gia Khánh', 'Hứa Vĩ Văn, Anh Tú, Phương Ly', 'P',
 'Giữa mặt biển lặng như gương lúc bình minh đỏ cam, một ông lão ngư dân lặng lẽ chèo chiếc thuyền nhỏ ra khơi, mang theo câu chuyện đời bình dị, cô đơn nhưng đầy thanh thản.',
 'assets/img/posters/movie3.png', NULL, DATE_SUB(CURDATE(), INTERVAL 5 DAY), 'now_showing'),

(4, 'Thám Tử Mèo', 'tham-tu-meo', 'Hoạt hình', 95, 'Đặng Minh Khôi', 'Lồng tiếng: Thành Lộc, Hữu Châu', 'P',
 'Chú mèo hoang thông minh đội mũ thám tử cầm kính lúp cùng cậu bé hàng xóm dấn thân vào cuộc điều tra những vụ mất tích đồ vật kỳ lạ tại khu phố nhỏ rực rỡ sắc màu.',
 'assets/img/posters/movie4.png', NULL, DATE_SUB(CURDATE(), INTERVAL 3 DAY), 'now_showing'),

(5, 'Hành Tinh Cuối Cùng', 'hanh-tinh-cuoi-cung', 'Khoa học viễn tưởng', 132, 'Vũ Khoa', 'Liên Bỉnh Phát, Kaity Nguyễn', 'T13',
 'Sau hành trình dài xuyên không gian sâu thẳm, người phi hành gia đơn độc đặt chân lên rìa đá tối, hướng mắt về hành tinh xanh lục phát sáng bí ẩn có thể là ngôi nhà mới của nhân loại.',
 'assets/img/posters/movie5.png', NULL, DATE_SUB(CURDATE(), INTERVAL 2 DAY), 'now_showing'),

(6, 'Mùa Hè Cũ', 'mua-he-cu', 'Tình cảm', 104, 'Nguyễn Nhật Trung', 'Tuấn Trần, Trúc Anh, Trần Nghĩa', 'K',
 'Ba người bạn thời niên thiếu ngồi bên hiên ngôi nhà gỗ ven biển ngắm hoàng hôn hồng cam rực rỡ, cùng ôn lại lời hẹn ước mùa hè năm ấy trước khi mỗi người bước sang một ngả đường riêng.',
 'assets/img/posters/movie6.png', NULL, CURDATE(), 'now_showing'),

(7, 'Cổng Thời Gian', 'cong-thoi-gian', 'Phiêu lưu', 126, 'Victor Vũ Giả Định', 'Thuận Nguyễn, Tiểu Vy', 'T13',
 'Một cánh cổng đá cổ xưa bất ngờ phát sáng trên đỉnh núi, mở ra lối đi xuyên thời gian dẫn tới thành phố biển tương lai rực rỡ ánh đèn bên những cây cầu bắc qua dòng sông lớn.',
 'assets/img/posters/movie7.png', NULL, DATE_ADD(CURDATE(), INTERVAL 2 DAY), 'now_showing'),

(8, 'Rừng Thì Thầm', 'rung-thi-tham', 'Gia đình', 98, 'Trần Lý', 'Kiều Minh Tuấn, Diệu Nhi, Bé Bảo Ngọc', 'P',
 'Chuyến dã ngoại đưa cả gia đình lạc vào khu rừng nguyên sinh huyền diệu ngập tràn nấm phát sáng xanh ngọc và những linh hồn rừng nhỏ bé dễ thương luôn bảo vệ thiên nhiên.',
 'assets/img/posters/movie8.png', NULL, DATE_ADD(CURDATE(), INTERVAL 7 DAY), 'coming_soon'),

(9, 'Nhà Hát Ma', 'nha-hat-ma', 'Kinh dị', 110, 'Phan Gia Nhật Linh Giả Định', 'Quang Sự, Thúy Ngân', 'T18',
 'Bên trong nhà hát kịch bỏ hoang với tấm rèm nhung đỏ rách nát, một chùm đèn sân khấu duy nhất tự động bật sáng mỗi đêm, rọi thẳng vào chiếc ghế trống cùng bóng mờ bí ẩn phía sau.',
 'assets/img/posters/movie9.png', NULL, DATE_ADD(CURDATE(), INTERVAL 10 DAY), 'coming_soon'),

(10, 'Chuyến Tàu Đêm', 'chuyen-tau-dem', 'Trinh thám', 115, 'Lê Thanh Sơn Giả Định', 'Johnny Trí Nguyễn, Nhã Phương', 'T16',
 'Đoàn tàu tốc hành lao xuyên màn sương đêm dày đặc với những ô cửa sổ sáng vàng ấm áp. Ở toa cuối cùng, một bóng người bí ẩn lặng lẽ quan sát từng hành khách để truy tìm hung thủ.',
 'assets/img/posters/movie10.png', NULL, DATE_ADD(CURDATE(), INTERVAL 14 DAY), 'coming_soon');

-- ============================================================================
-- 3. DỮ LIỆU BẢNG rooms (3 Phòng chiếu tại CineGo Đà Nẵng)
-- ============================================================================
INSERT INTO rooms (id, name, total_rows, total_cols, screen_type, status) VALUES
(1, 'Phòng 01 - Hàn Giang', 6, 8, '2D Tiêu chuẩn', 'active'),
(2, 'Phòng 02 - Sơn Trà', 6, 10, '2D Màn hình lớn', 'active'),
(3, 'Phòng 03 - Mỹ Khê', 6, 6, 'Phòng chiếu VIP', 'active');

-- ============================================================================
-- 4. DỮ LIỆU BẢNG seats (Sơ đồ ghế cho 3 phòng: Hàng A-B Thường, C-E VIP, F Đôi)
-- ============================================================================

-- 4.1. Phòng 01 (6 hàng A-F x 8 cột = 48 ghế)
INSERT INTO seats (room_id, seat_row, seat_col, seat_code, seat_type) VALUES
-- Hàng A (Thường)
(1,'A',1,'A1','standard'),(1,'A',2,'A2','standard'),(1,'A',3,'A3','standard'),(1,'A',4,'A4','standard'),
(1,'A',5,'A5','standard'),(1,'A',6,'A6','standard'),(1,'A',7,'A7','standard'),(1,'A',8,'A8','standard'),
-- Hàng B (Thường)
(1,'B',1,'B1','standard'),(1,'B',2,'B2','standard'),(1,'B',3,'B3','standard'),(1,'B',4,'B4','standard'),
(1,'B',5,'B5','standard'),(1,'B',6,'B6','standard'),(1,'B',7,'B7','standard'),(1,'B',8,'B8','standard'),
-- Hàng C (VIP)
(1,'C',1,'C1','vip'),(1,'C',2,'C2','vip'),(1,'C',3,'C3','vip'),(1,'C',4,'C4','vip'),
(1,'C',5,'C5','vip'),(1,'C',6,'C6','vip'),(1,'C',7,'C7','vip'),(1,'C',8,'C8','vip'),
-- Hàng D (VIP)
(1,'D',1,'D1','vip'),(1,'D',2,'D2','vip'),(1,'D',3,'D3','vip'),(1,'D',4,'D4','vip'),
(1,'D',5,'D5','vip'),(1,'D',6,'D6','vip'),(1,'D',7,'D7','vip'),(1,'D',8,'D8','vip'),
-- Hàng E (VIP)
(1,'E',1,'E1','vip'),(1,'E',2,'E2','vip'),(1,'E',3,'E3','vip'),(1,'E',4,'E4','vip'),
(1,'E',5,'E5','vip'),(1,'E',6,'E6','vip'),(1,'E',7,'E7','vip'),(1,'E',8,'E8','vip'),
-- Hàng F (Ghế Đôi - Couple)
(1,'F',1,'F1','couple'),(1,'F',2,'F2','couple'),(1,'F',3,'F3','couple'),(1,'F',4,'F4','couple'),
(1,'F',5,'F5','couple'),(1,'F',6,'F6','couple'),(1,'F',7,'F7','couple'),(1,'F',8,'F8','couple');

-- 4.2. Phòng 02 (6 hàng A-F x 10 cột = 60 ghế)
INSERT INTO seats (room_id, seat_row, seat_col, seat_code, seat_type) VALUES
-- Hàng A (Thường)
(2,'A',1,'A1','standard'),(2,'A',2,'A2','standard'),(2,'A',3,'A3','standard'),(2,'A',4,'A4','standard'),(2,'A',5,'A5','standard'),
(2,'A',6,'A6','standard'),(2,'A',7,'A7','standard'),(2,'A',8,'A8','standard'),(2,'A',9,'A9','standard'),(2,'A',10,'A10','standard'),
-- Hàng B (Thường)
(2,'B',1,'B1','standard'),(2,'B',2,'B2','standard'),(2,'B',3,'B3','standard'),(2,'B',4,'B4','standard'),(2,'B',5,'B5','standard'),
(2,'B',6,'B6','standard'),(2,'B',7,'B7','standard'),(2,'B',8,'B8','standard'),(2,'B',9,'B9','standard'),(2,'B',10,'B10','standard'),
-- Hàng C (VIP)
(2,'C',1,'C1','vip'),(2,'C',2,'C2','vip'),(2,'C',3,'C3','vip'),(2,'C',4,'C4','vip'),(2,'C',5,'C5','vip'),
(2,'C',6,'C6','vip'),(2,'C',7,'C7','vip'),(2,'C',8,'C8','vip'),(2,'C',9,'C9','vip'),(2,'C',10,'C10','vip'),
-- Hàng D (VIP)
(2,'D',1,'D1','vip'),(2,'D',2,'D2','vip'),(2,'D',3,'D3','vip'),(2,'D',4,'D4','vip'),(2,'D',5,'D5','vip'),
(2,'D',6,'D6','vip'),(2,'D',7,'D7','vip'),(2,'D',8,'D8','vip'),(2,'D',9,'D9','vip'),(2,'D',10,'D10','vip'),
-- Hàng E (VIP)
(2,'E',1,'E1','vip'),(2,'E',2,'E2','vip'),(2,'E',3,'E3','vip'),(2,'E',4,'E4','vip'),(2,'E',5,'E5','vip'),
(2,'E',6,'E6','vip'),(2,'E',7,'E7','vip'),(2,'E',8,'E8','vip'),(2,'E',9,'E9','vip'),(2,'E',10,'E10','vip'),
-- Hàng F (Ghế Đôi - Couple)
(2,'F',1,'F1','couple'),(2,'F',2,'F2','couple'),(2,'F',3,'F3','couple'),(2,'F',4,'F4','couple'),(2,'F',5,'F5','couple'),
(2,'F',6,'F6','couple'),(2,'F',7,'F7','couple'),(2,'F',8,'F8','couple'),(2,'F',9,'F9','couple'),(2,'F',10,'F10','couple');

-- 4.3. Phòng 03 (6 hàng A-F x 6 cột = 36 ghế)
INSERT INTO seats (room_id, seat_row, seat_col, seat_code, seat_type) VALUES
-- Hàng A (Thường)
(3,'A',1,'A1','standard'),(3,'A',2,'A2','standard'),(3,'A',3,'A3','standard'),(3,'A',4,'A4','standard'),(3,'A',5,'A5','standard'),(3,'A',6,'A6','standard'),
-- Hàng B (Thường)
(3,'B',1,'B1','standard'),(3,'B',2,'B2','standard'),(3,'B',3,'B3','standard'),(3,'B',4,'B4','standard'),(3,'B',5,'B5','standard'),(3,'B',6,'B6','standard'),
-- Hàng C (VIP)
(3,'C',1,'C1','vip'),(3,'C',2,'C2','vip'),(3,'C',3,'C3','vip'),(3,'C',4,'C4','vip'),(3,'C',5,'C5','vip'),(3,'C',6,'C6','vip'),
-- Hàng D (VIP)
(3,'D',1,'D1','vip'),(3,'D',2,'D2','vip'),(3,'D',3,'D3','vip'),(3,'D',4,'D4','vip'),(3,'D',5,'D5','vip'),(3,'D',6,'D6','vip'),
-- Hàng E (VIP)
(3,'E',1,'E1','vip'),(3,'E',2,'E2','vip'),(3,'E',3,'E3','vip'),(3,'E',4,'E4','vip'),(3,'E',5,'E5','vip'),(3,'E',6,'E6','vip'),
-- Hàng F (Ghế Đôi - Couple)
(3,'F',1,'F1','couple'),(3,'F',2,'F2','couple'),(3,'F',3,'F3','couple'),(3,'F',4,'F4','couple'),(3,'F',5,'F5','couple'),(3,'F',6,'F6','couple');

-- ============================================================================
-- 5. DỮ LIỆU BẢNG price_rules (Bảng giá theo Loại ghế x Khung giờ)
--    - morning: Trước 12:00 (Thứ 2 - Thứ 6)
--    - afternoon: Từ 12:00 đến trước 17:00 (Thứ 2 - Thứ 6)
--    - evening: Từ 17:00 trở đi (Thứ 2 - Thứ 6)
--    - weekend: Cả ngày Thứ 7 và Chủ Nhật
-- ============================================================================
INSERT INTO price_rules (seat_type, time_slot, price, description) VALUES
-- Ghế Thường (standard)
('standard', 'morning',    55000.00, 'Ghế Thường - Suất Sáng (Trước 12h, T2-T6)'),
('standard', 'afternoon',  65000.00, 'Ghế Thường - Suất Chiều (12h-17h, T2-T6)'),
('standard', 'evening',    75000.00, 'Ghế Thường - Suất Tối (Sau 17h, T2-T6)'),
('standard', 'weekend',    85000.00, 'Ghế Thường - Cuối tuần (Thứ 7, Chủ Nhật)'),
-- Ghế VIP (vip)
('vip',      'morning',    70000.00, 'Ghế VIP - Suất Sáng (Trước 12h, T2-T6)'),
('vip',      'afternoon',  80000.00, 'Ghế VIP - Suất Chiều (12h-17h, T2-T6)'),
('vip',      'evening',    95000.00, 'Ghế VIP - Suất Tối (Sau 17h, T2-T6)'),
('vip',      'weekend',   105000.00, 'Ghế VIP - Cuối tuần (Thứ 7, Chủ Nhật)'),
-- Ghế Đôi (couple)
('couple',   'morning',   130000.00, 'Ghế Đôi - Suất Sáng (Trước 12h, T2-T6)'),
('couple',   'afternoon', 150000.00, 'Ghế Đôi - Suất Chiều (12h-17h, T2-T6)'),
('couple',   'evening',   175000.00, 'Ghế Đôi - Suất Tối (Sau 17h, T2-T6)'),
('couple',   'weekend',   190000.00, 'Ghế Đôi - Cuối tuần (Thứ 7, Chủ Nhật)');

-- ============================================================================
-- 6. DỮ LIỆU BẢNG showtimes (Trải đều 7 ngày tới + 1 suất quá khứ để test ẩn suất)
--    Sử dụng TIMESTAMP(CURDATE(), 'HH:MM:SS') và DATE_ADD để dữ liệu luôn mới
--    bất kể ngày nào sinh viên import file SQL đi bảo vệ đồ án.
-- ============================================================================
INSERT INTO showtimes (id, movie_id, room_id, start_time, end_time, base_price, status) VALUES
-- 1 Suất chiếu đã qua (hôm qua) -> dùng để kiểm tra yêu cầu "Suất chiếu đã qua tự ẩn"
(1, 1, 1, TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 1 DAY), '19:00:00'), TIMESTAMP(DATE_SUB(CURDATE(), INTERVAL 1 DAY), '21:00:00'), 65000.00, 'scheduled'),

-- NGÀY HÔM NAY (CURDATE) - Đặt các suất chiều tối muộn để dễ test trong ngày
(2, 1, 1, TIMESTAMP(CURDATE(), '18:30:00'), TIMESTAMP(CURDATE(), '20:30:00'), 65000.00, 'scheduled'),
(3, 1, 2, TIMESTAMP(CURDATE(), '21:15:00'), TIMESTAMP(CURDATE(), '23:15:00'), 65000.00, 'scheduled'),
(4, 2, 2, TIMESTAMP(CURDATE(), '19:00:00'), TIMESTAMP(CURDATE(), '20:50:00'), 65000.00, 'scheduled'),
(5, 3, 3, TIMESTAMP(CURDATE(), '20:00:00'), TIMESTAMP(CURDATE(), '21:55:00'), 65000.00, 'scheduled'),
(6, 5, 1, TIMESTAMP(CURDATE(), '21:30:00'), TIMESTAMP(CURDATE(), '23:45:00'), 65000.00, 'scheduled'),

-- NGÀY MAI (+1 DAY) - Đủ 3 khung giờ Sáng / Chiều / Tối
(7,  1, 1, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '09:30:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '11:30:00'), 65000.00, 'scheduled'),
(8,  1, 1, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '14:00:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '16:00:00'), 65000.00, 'scheduled'),
(9,  1, 2, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '19:30:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '21:30:00'), 65000.00, 'scheduled'),
(10, 2, 2, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '10:00:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '11:50:00'), 65000.00, 'scheduled'),
(11, 3, 3, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '15:00:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '16:55:00'), 65000.00, 'scheduled'),
(12, 4, 3, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '18:30:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '20:10:00'), 65000.00, 'scheduled'),
(13, 5, 1, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '20:30:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 1 DAY), '22:45:00'), 65000.00, 'scheduled'),

-- NGÀY KIA (+2 DAYS)
(14, 1, 1, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 2 DAY), '10:15:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 2 DAY), '12:15:00'), 65000.00, 'scheduled'),
(15, 2, 1, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 2 DAY), '14:30:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 2 DAY), '16:20:00'), 65000.00, 'scheduled'),
(16, 4, 2, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 2 DAY), '09:00:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 2 DAY), '10:40:00'), 65000.00, 'scheduled'),
(17, 5, 2, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 2 DAY), '19:00:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 2 DAY), '21:15:00'), 65000.00, 'scheduled'),
(18, 6, 3, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 2 DAY), '20:15:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 2 DAY), '22:00:00'), 65000.00, 'scheduled'),

-- NGÀY +3 DAYS
(19, 1, 2, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 3 DAY), '18:00:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 3 DAY), '20:00:00'), 65000.00, 'scheduled'),
(20, 3, 1, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 3 DAY), '14:00:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 3 DAY), '15:55:00'), 65000.00, 'scheduled'),
(21, 6, 3, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 3 DAY), '10:00:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 3 DAY), '11:45:00'), 65000.00, 'scheduled'),

-- NGÀY +4 DAYS
(22, 2, 1, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 4 DAY), '20:00:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 4 DAY), '21:50:00'), 65000.00, 'scheduled'),
(23, 4, 3, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 4 DAY), '09:30:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 4 DAY), '11:10:00'), 65000.00, 'scheduled'),
(24, 5, 2, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 4 DAY), '15:30:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 4 DAY), '17:45:00'), 65000.00, 'scheduled'),

-- NGÀY +5 DAYS (Phim số 7 Huyền Thoại Ngũ Hành Sơn bắt đầu khởi chiếu)
(25, 7, 2, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 5 DAY), '19:00:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 5 DAY), '21:10:00'), 65000.00, 'scheduled'),
(26, 1, 1, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 5 DAY), '20:30:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 5 DAY), '22:30:00'), 65000.00, 'scheduled'),
(27, 6, 3, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 5 DAY), '14:15:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 5 DAY), '16:00:00'), 65000.00, 'scheduled'),

-- NGÀY +6 DAYS
(28, 7, 2, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 6 DAY), '10:00:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 6 DAY), '12:10:00'), 65000.00, 'scheduled'),
(29, 7, 2, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 6 DAY), '19:30:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 6 DAY), '21:40:00'), 65000.00, 'scheduled'),
(30, 5, 1, TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 6 DAY), '18:00:00'), TIMESTAMP(DATE_ADD(CURDATE(), INTERVAL 6 DAY), '20:15:00'), 65000.00, 'scheduled');

-- ============================================================================
-- 7. DỮ LIỆU MẪU BẢNG bookings & booking_seats
--    Tạo sẵn 1 đơn đặt vé thành công ở suất chiếu số 7 (Ngày mai 09:30, Phòng 1)
--    với 2 ghế VIP C4 (id=20) và C5 (id=21) để thấy ngay ghế "đã đặt" trên sơ đồ.
-- ============================================================================
INSERT INTO bookings (id, booking_code, user_id, showtime_id, seat_snapshot, total_amount, payment_method, status, booked_at) VALUES
(1, 'CG-DEMO-0001', 2, 7, 'C4, C5', 140000.00, 'SIMULATED_QR', 'paid', NOW());

INSERT INTO booking_seats (booking_id, showtime_id, seat_id, unit_price) VALUES
(1, 7, 20, 70000.00),
(1, 7, 21, 70000.00);

