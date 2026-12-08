# CineGo Đà Nẵng — Website Đặt Vé Xem Phim Trực Tuyến

Đồ án cơ sở xây dựng website đặt vé xem phim cho rạp **CineGo Đà Nẵng** bằng **HTML5, CSS3, JavaScript thuần (Fetch API)** kết hợp **PHP 8 (PDO)** và **MySQL / MariaDB (InnoDB, utf8mb4)** — không dùng thư viện hay CDN bên ngoài.

## 1. Mục tiêu đề tài
- Xây dựng trọn vẹn quy trình đặt vé trực tuyến: xem phim → xem lịch chiếu & bảng giá → chọn ghế trên sơ đồ phòng → thanh toán thử nghiệm → nhận vé điện tử & tự hủy vé.
- Giải quyết bài toán **chống đặt trùng ghế (Concurrency Control)** ở phía máy chủ và CSDL:
  - Giữ ghế tạm thời **5 phút** (`seat_holds`) và tự động dọn ghế quá hạn (`includes/cleanup_holds.php`).
  - Khóa dòng trong giao dịch bằng `TRANSACTION` + `SELECT ... FOR UPDATE` (`includes/seat_service.php`).
  - Ràng buộc duy nhất `UNIQUE (showtime_id, seat_id)` trên bảng `booking_seats` làm chốt chặn cuối cùng.
- Tính giá vé hoàn toàn tại máy chủ theo ma trận **Loại ghế × Khung giờ** (`price_rules`), phân quyền chặt chẽ bằng Session + CSRF Token.

## 2. Cài đặt & chạy dự án (XAMPP)

1. Đặt thư mục dự án trong `htdocs` của XAMPP (ví dụ `C:\xampp\htdocs\do_an_co_so_2`) hoặc trỏ `DocumentRoot` / Alias của Apache về thư mục gốc dự án.
2. Mở **XAMPP Control Panel**, bật **Apache** và **MySQL** (mặc định trong `includes/db.php`: `127.0.0.1:3306`, CSDL `cinego`, user `root`, mật khẩu rỗng).
3. Khởi tạo cấu trúc bảng và nạp dữ liệu mẫu (8 tài khoản, 15 phim, 4 phòng chiếu – 192 ghế, bảng giá 12 mức) bằng PowerShell tại thư mục gốc dự án (hoặc tab Import của phpMyAdmin):
   ```powershell
   Get-Content database/schema.sql -Raw | C:\xampp\mysql\bin\mysql.exe -u root --default-character-set=utf8mb4
   Get-Content database/seed.sql   -Raw | C:\xampp\mysql\bin\mysql.exe -u root --default-character-set=utf8mb4 cinego
   C:\xampp\php\php.exe database/reseed_dates.php
   C:\xampp\php\php.exe database/migrate_avatar_column.php
   ```
4. Mở trình duyệt truy cập từ thư mục gốc dự án *(máy hiện tại chạy Apache cổng `8080`; nếu XAMPP dùng cổng mặc định `80` thì bỏ `:8080`)*:
   - **Trang khách hàng:** `http://localhost:8080/do_an_co_so_2/public/index.html` (hoặc `http://localhost:8080/do_an_co_so_2/` / `http://localhost:8080/cinego/`)
   - **Trang quản trị (Admin):** `http://localhost:8080/do_an_co_so_2/admin/index.html`

## 3. Tài khoản demo

Mật khẩu chung của toàn bộ tài khoản mẫu là **`123456`** (băm Bcrypt bằng `password_hash()`):

| Vai trò | Họ tên | Email | Mật khẩu |
| :--- | :--- | :--- | :--- |
| **Quản trị viên (Admin)** | Quản Trị Viên CineGo | `admin@cinego.vn` | `123456` |
| **Thành viên** | Nguyễn Minh Hưng | `minhhung@cinego.vn` | `123456` |
| **Thành viên** | Trần Gia Huy | `giahuy@cinego.vn` | `123456` |
| **Thành viên** | Lê Thị Minh Châu | `minhchau@cinego.vn` | `123456` |
| **Thành viên** | Phạm Quốc Bảo | `quocbao@cinego.vn` | `123456` |

*(Ngoài ra còn 3 thành viên mẫu khác trong `database/seed.sql`: `yennhi@cinego.vn`, `tuankiet@cinego.vn`, `ngocanh@cinego.vn`.)*

## 4. Các chức năng chính
- **Khách vãng lai:** Xem trang chủ (banner phim nổi bật tự đổi 5 giây, phim đang chiếu, lịch chiếu theo ngày tự ẩn suất đã qua, phim sắp chiếu), tìm/lọc phim có phân trang (`public/movies.html`), xem bảng giá (`public/pricing.html`), gửi góp ý liên hệ (`public/contact.html`), đăng ký / đăng nhập.
- **Thành viên:** Chọn ghế Thường / VIP / Đôi trên sơ đồ phòng, giữ ghế riêng 5 phút (đồng bộ mỗi 3 giây), thanh toán thử nghiệm, xem/in vé điện tử kèm mã QR, tự hủy vé khi còn trước giờ chiếu ít nhất **2 giờ (120 phút)**, cập nhật hồ sơ & đổi mật khẩu (`public/profile.html`).
- **Quản trị viên:** Thống kê doanh thu, CRUD Phim (kèm tải ảnh poster `<= 2MB`), Phòng chiếu, Suất chiếu (chặn trùng giờ phòng + làm mới lịch 7 ngày), Giá vé, Đơn đặt vé và Người dùng.
- **Tự động bổ sung lịch chiếu:** Khi mở trang khách (`api/movies.php`, `api/showtimes.php`), hệ thống tự kiểm tra và chỉ bổ sung các suất còn thiếu trong 7 ngày tới (tối đa mỗi 10 phút, dùng `GET_LOCK` chống chạy chồng, không xóa/sửa suất cũ hay suất đã hủy). Để tắt cơ chế này, đổi `define('AUTO_SCHEDULE', false)` trong `includes/db.php`.

## 5. Cách mở trang kiểm thử đặt trùng ghế
Trang kiểm thử không đặt liên kết trên giao diện khách hàng để giữ luồng mua vé tự nhiên. Khi bảo vệ đồ án:
1. Đăng nhập tài khoản **Quản trị viên** (`admin@cinego.vn` / `123456`).
2. Mở trực tiếp bằng URL: `http://localhost:8080/do_an_co_so_2/public/concurrency-test.html` (hoặc bấm nút **Kiểm thử trùng ghế** trên đầu trang Quản trị `admin/index.html`).
3. Chọn suất chiếu, ghế và bấm **Gửi 2 yêu cầu đồng thời** để kiểm chứng chỉ 1 người giữ/đặt thành công, người còn lại nhận mã `409 Conflict`.
