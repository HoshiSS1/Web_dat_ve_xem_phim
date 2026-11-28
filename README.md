# CineGo Đà Nẵng — Hệ Thống Đặt Vé Xem Phim Trực Tuyến

Đồ án cơ sở ngành Công nghệ Thông tin: **Website đặt vé xem phim trực tuyến CineGo Đà Nẵng** xây dựng bằng **HTML5, CSS3, JavaScript thuần (Fetch API)** kết hợp **PHP 8 thuần (PDO)** và **MySQL / MariaDB (InnoDB, utf8mb4)** — không phụ thuộc framework hay CDN bên ngoài, hoạt động trọn vẹn trong môi trường mạng cục bộ (offline).

Dự án giải quyết bài toán cốt lõi của hệ thống bán vé thời gian thực: **Giữ ghế tạm thời 5 phút (`seat_holds`)**, **Chống đặt trùng ghế (Concurrency Control / Race Condition)** bằng `TRANSACTION` + `SELECT ... FOR UPDATE` + `UNIQUE KEY`, **Tính giá tự động phía máy chủ**, **Tự hủy vé trước giờ chiếu 2 giờ**, cùng hệ thống **Hồ sơ cá nhân & Quản trị phân quyền đầy đủ**.

---

## 1. Tính Năng Chính Theo Nhóm Người Dùng

### 1.1. Khách vãng lai (Guest — Chưa đăng nhập)
- Xem trang chủ với sân khấu mô phỏng trực quan cơ chế giữ ghế 5 phút chống đặt trùng, danh sách phim **Đang chiếu** và **Sắp chiếu**.
- Tìm kiếm phim theo tên, thể loại, đạo diễn, diễn viên; lọc phim theo trạng thái và phân loại độ tuổi (`P`, `K`, `T13`, `T16`, `T18`) kèm chú giải tiếng Việt rõ ràng.
- Xem trang chi tiết phim, bảng giá niêm yết theo khung giờ và lịch suất chiếu 7 ngày tới (**tự động ẩn các suất đã qua giờ** `start_time > NOW()`).
- Mở sơ đồ ghế ở chế độ xem trước (cần đăng nhập để giữ ghế).
- Đăng ký tài khoản thành viên mới và đăng nhập (hỗ trợ `return_url` an toàn quay lại đúng suất chiếu đang xem).

### 1.2. Thành viên (Member — Đã đăng nhập)
- Chọn/bỏ chọn ghế trực tiếp trên sơ đồ phòng chiếu (ghế **Thường**, **VIP**, **Ghế Đôi cho 2 người**), xem mô phỏng góc nhìn tương đối tới màn hình và gợi ý tránh để trống ghế lẻ.
- **Giữ ghế tạm riêng trong 5 phút** (`300` giây, tối đa `8` ghế/suất) kèm đồng hồ đếm ngược trực tiếp và đồng bộ sơ đồ mỗi `3` giây (tự tạm dừng khi ẩn tab, tự hồi phục khi mạng chập chờn).
- **Thanh toán mô phỏng** (VietQR, Ví MoMo, Thẻ ATM nội địa giả lập — không trừ tiền thật) thực thi nguyên tử trong 1 giao dịch CSDL.
- Nhận **Vé điện tử (E-Ticket)** định dạng `CG-YYYYMMDD-XXXXXX` kèm mã QR SVG sinh tất định offline, sao chép mã vé, mở **Chế độ soát vé độ tương phản cao**, in vé (`@media print`) và tải tệp lịch nhắc **`.ics` chuẩn RFC 5545** (báo trước 3 giờ chiếu — còn 1 giờ trước mốc khóa hủy trực tuyến).
- Xem lịch sử **Vé của tôi** và **Tự hủy vé trực tuyến** khi còn cách giờ chiếu ít nhất **2 giờ (`120` phút)**, tự động trả ghế về trạng thái trống ngay lập tức.
- Quản lý **Hồ sơ cá nhân (`public/profile.html`)**: xem thống kê đơn vé (hiệu lực / đã hủy), cập nhật họ tên & số điện thoại nhận vé, **đổi mật khẩu** (xác minh mật khẩu cũ, cấp lại `PHPSESSID` và CSRF token mới).

### 1.3. Quản trị viên (Admin)
- **Thống kê & Doanh thu:** Tổng doanh thu, số đơn hợp lệ/đã hủy, tổng ghế đã bán, biểu đồ doanh thu theo ngày chiếu và theo bộ phim vẽ bằng CSS thuần.
- **Quản lý Phim (CRUD):** Thêm, sửa, xóa phim; tải lên ảnh Poster có kiểm tra Magic Bytes thực tế (`finfo`) và giới hạn dung lượng `<= 2MB`.
- **Quản lý Phòng chiếu (CRUD):** Tạo phòng mới và tự động sinh sơ đồ ghế; khóa sửa kích thước khi phòng đã phát sinh vé bán.
- **Quản lý Suất chiếu (CRUD):** Xếp lịch chiếu có kiểm tra **chặn trùng giờ trong cùng một phòng chiếu** (tính cả 15 phút dọn phòng) và công cụ làm mới lịch mẫu 7 ngày tới.
- **Quản lý Giá vé:** Cập nhật trực tiếp ma trận 12 mức giá (`3` loại ghế × `4` khung giờ).
- **Vé đã bán:** Lọc đơn vé theo ngày chiếu, bộ phim, trạng thái và tính tổng doanh thu theo bộ lọc.
- **Quản lý Người dùng:** Tìm kiếm theo họ tên/email/SĐT, lọc vai trò/trạng thái, phân trang, khóa/mở khóa tài khoản và cấp/hạ quyền Admin (có bảo vệ ở tầng máy chủ chống tự khóa, tự hạ quyền hoặc làm hệ thống hết Admin hoạt động).
- **Phòng thí nghiệm Đồng thời (`public/concurrency-test.html`):** Bắn 2 yêu cầu song song (`Promise.all`) vào cùng 1 ghế để kiểm chứng trực tiếp cơ chế chống đặt trùng ghế.

---

## 2. Bảng Vai Trò & Phân Quyền Bảo Vệ Ở Phía Máy Chủ

Mọi quyền hạn đều được xác thực trực tiếp trên máy chủ PHP (`includes/auth.php`) dựa trên `$_SESSION['user']` và đối chiếu trạng thái `is_active` trong CSDL ở mỗi yêu cầu — hoàn toàn không tin dữ liệu từ trình duyệt gửi lên.

| Vai trò | Được phép thực hiện | Bị chặn thực hiện | Chốt chặn tại Server (File & Mã HTTP) |
| :--- | :--- | :--- | :--- |
| **Khách (Guest)** | Xem trang chủ, tìm/lọc phim, xem lịch chiếu, xem trước sơ đồ ghế, đăng ký, đăng nhập | Giữ/nhả ghế, đặt vé, xem/hủy vé, xem/sửa hồ sơ, vào trang/API Admin, chạy Lab đồng thời | `requireLogin()` trong `includes/auth.php` trả **`401 Unauthorized`** |
| **Thành viên (Member)** | Mọi quyền của Khách + Giữ ghế 5 phút, đặt vé, xem/in vé điện tử, tải `.ics`, hủy vé của chính mình (`>= 120` phút), sửa họ tên/SĐT & đổi mật khẩu của chính mình | Sửa hồ sơ hoặc xem/hủy vé của người khác; đổi `email`/`role` của mình; gọi mọi API `api/admin/*` hoặc `api/concurrency_test.php` | `api/profile.php` chỉ lấy `$_SESSION['user']['id']`; `api/bookings.php` kiểm tra `user_id` (`403`); `requireAdmin()` trả **`403 Forbidden`** |
| **Thành viên bị khóa (`is_active = 0`)** | Chỉ xem các trang công khai như Khách | Đăng nhập mới hoặc tiếp tục dùng phiên đang mở để giữ ghế/đặt vé/sửa hồ sơ | `api/auth.php` chặn đăng nhập (**`403`**); `getCurrentUser()` & `requireLogin()` trong `includes/auth.php` tự hủy phiên và trả **`403 Forbidden`** ngay ở request kế tiếp |
| **Quản trị viên (Admin)** | Toàn bộ quyền Thành viên + truy cập `/admin/index.html`, gọi `api/admin/*` và chạy `api/concurrency_test.php` | Tự khóa tài khoản của chính mình, tự hạ quyền của chính mình, hoặc khóa/hạ quyền làm hệ thống không còn Admin nào đang hoạt động | `api/admin/users.php` khóa dòng `SELECT ... FOR UPDATE` và chặn bằng **`409 Conflict`**; mọi lệnh ghi thiếu CSRF bị `verifyCsrfToken()` chặn bằng **`403 Forbidden`** |

---

## 3. Công Nghệ & Cấu Trúc Thư Mục

- **Frontend:** HTML5 ngữ nghĩa, CSS3 thuần (Custom Properties `:root`, CSS Grid/Flexbox, Responsive `320px–1920px`, `@media print`, `prefers-reduced-motion`), JavaScript ES6+ thuần (`Fetch API`), font **Be Vietnam Pro** self-host `.woff2` chạy offline.
- **Backend:** PHP 8+ thuần (`declare(strict_types=1)`, PDO với `ERRMODE_EXCEPTION` và `EMULATE_PREPARES = false`, Bcrypt `password_hash` / `password_verify`, Session `HttpOnly` + `SameSite=Lax`, CSRF Token `hash_equals`).
- **Cơ sở dữ liệu:** MySQL 5.7+ / MariaDB 10.4+ (`InnoDB`, bảng mã `utf8mb4_unicode_ci`).

```text
<thư mục dự án>/
├── admin/                        # Giao diện Quản trị viên (7 phân hệ)
│   ├── index.html                # Trang Dashboard, Phim, Phòng, Suất chiếu, Giá vé, Vé bán, Người dùng
│   └── admin.js                  # Logic JS phía Admin
├── api/                          # Hệ thống JSON API viết bằng PHP 8 thuần
│   ├── admin/                    # API dành riêng cho Admin (requireAdmin + verifyCsrfToken)
│   │   ├── movies.php            # CRUD phim & Upload poster (kiểm tra MIME thực tế <= 2MB)
│   │   ├── prices.php            # Xem & cập nhật 12 quy tắc giá vé
│   │   ├── rooms.php             # CRUD phòng chiếu & tự động sinh sơ đồ ghế
│   │   ├── showtimes.php         # CRUD suất chiếu, chặn trùng giờ phòng & gọi reseed_dates
│   │   ├── stats.php             # Thống kê KPI, biểu đồ doanh thu & lọc danh sách vé bán
│   │   └── users.php             # Danh sách, tìm kiếm/phân trang, khóa/mở & đổi vai trò người dùng
│   ├── auth.php                  # Đăng ký, đăng nhập, đăng xuất, đồng bộ phiên (action=me)
│   ├── bookings.php              # Xác nhận đặt vé, chi tiết mã vé, Vé của tôi, hủy vé (>= 120 phút)
│   ├── concurrency_test.php      # API mô phỏng tranh chấp ghế đồng thời (Admin)
│   ├── movies.php                # Danh sách phim, bộ lọc & chi tiết phim cho khách
│   ├── profile.php               # Xem hồ sơ, sửa họ tên/SĐT, đổi mật khẩu (requireLogin)
│   ├── seats.php                 # Sơ đồ ghế, giữ ghế 5 phút (hold), nhả ghế (release/release_all)
│   └── showtimes.php             # Lịch suất chiếu 7 ngày tới (tự ẩn suất đã qua giờ)
├── database/                     # Kịch bản Cơ sở dữ liệu & dữ liệu mẫu
│   ├── schema.sql                # Khởi tạo CSDL cinego và 9 bảng InnoDB
│   ├── seed.sql                  # Dữ liệu mẫu ban đầu (3 tài khoản, 10 phim giả định, 3 phòng, 144 ghế)
│   ├── reseed_dates.php          # Làm mới lịch chiếu 7 ngày tới (>= 3 suất/phim/ngày, hôm nay >= +30p)
│   └── update_posters.php        # Công cụ đồng bộ đường dẫn ảnh poster nội bộ
├── includes/                     # Thư viện lõi phía Server
│   ├── auth.php                  # Session an toàn, CSRF Token, getCurrentUser(), requireLogin(), requireAdmin()
│   ├── cleanup_holds.php         # Dọn bản ghi giữ ghế quá hạn 5 phút
│   ├── db.php                    # Kết nối PDO Singleton
│   ├── helpers.php               # Hàm sendJson(), lọc đầu vào, tính khung giờ chiếu
│   └── seat_service.php          # Nghiệp vụ cốt lõi: giữ ghế, tính giá, chốt vé, hủy vé bằng Transaction
├── public/                       # Giao diện Khách hàng & Thành viên (kèm stub public/api, public/admin)
│   ├── assets/
│   │   ├── css/style.css         # Hệ thống thiết kế CSS ("Điện ảnh có tiết chế")
│   │   ├── fonts/                # Font Be Vietnam Pro (.woff2) lưu cục bộ
│   │   ├── img/                  # Ảnh poster phim & ảnh mặc định lưu cục bộ
│   │   └── js/
│   │       ├── api.js            # Fetch wrapper, CSRF tự động, menu thống nhất toàn site
│   │       ├── app.js            # Trang chủ, mô phỏng Hero 4x8, danh sách/chi tiết phim, lịch chiếu
│   │       ├── auth.js           # Đăng nhập & đăng ký thành viên
│   │       ├── booking.js        # Sơ đồ ghế, góc nhìn, đếm ngược 5 phút, polling 3s, thanh toán
│   │       ├── my_tickets.js     # Vé điện tử, xuất lịch .ics, chế độ soát vé & hủy vé
│   │       └── profile.js        # Hồ sơ cá nhân & đổi mật khẩu
│   ├── index.html                # Trang chủ
│   ├── movies.html               # Danh sách phim & bộ lọc
│   ├── movie.html                # Chi tiết phim & suất chiếu
│   ├── booking.html              # Chọn ghế & thanh toán mô phỏng
│   ├── ticket-result.html        # Thẻ vé điện tử (E-Ticket)
│   ├── my-tickets.html           # Lịch sử Vé của tôi & Hủy vé
│   ├── profile.html              # Hồ sơ cá nhân
│   ├── login.html                # Đăng nhập / Đăng ký
│   └── concurrency-test.html     # Lab kiểm thử 2 người cùng đặt 1 ghế
├── index.php                     # Điều hướng gốc sang public/index.html
└── README.md                     # Tài liệu hướng dẫn dự án
```

---

## 4. Danh Sách API & Quy Ước Mã Lỗi HTTP

Mọi API trả về JSON thống nhất: `{"success": true|false, "message": "...", "data": {...}}`.

| Endpoint | Phương thức & Action | Quyền tối thiểu | Chức năng chính |
| :--- | :--- | :--- | :--- |
| `api/auth.php` | `GET ?action=me`<br>`POST ?action=register\|login\|logout` | Công khai / Đã đăng nhập | Lấy trạng thái phiên + CSRF token; đăng ký, đăng nhập, đăng xuất |
| `api/movies.php` | `GET ?action=list\|detail` | Công khai | Tìm/lọc danh sách phim và xem chi tiết phim |
| `api/showtimes.php` | `GET ?date=YYYY-MM-DD&movie_id=...` | Công khai | Lấy các tab 7 ngày và suất chiếu chưa qua giờ kèm số ghế trống |
| `api/seats.php` | `GET ?action=map`<br>`POST ?action=hold\|release\|release_all` | Công khai (`map`) / `requireLogin` (`POST`) | Tải sơ đồ ghế; giữ ghế 5 phút hoặc nhả ghế đang giữ |
| `api/bookings.php` | `GET ?action=detail\|my_tickets`<br>`POST ?action=confirm\|cancel` | `requireLogin` | Chốt đơn vé trong 1 Transaction, xem vé điện tử, hủy vé (`>= 120` phút) |
| `api/profile.php` | `GET ?action=get`<br>`POST ?action=update\|change_password` | `requireLogin` | Xem hồ sơ + thống kê vé; sửa họ tên/SĐT; đổi mật khẩu (xoay Session ID) |
| `api/admin/stats.php` | `GET ?action=overview\|bookings` | `requireAdmin` | Số liệu KPI, biểu đồ doanh thu và lọc danh sách đơn vé |
| `api/admin/movies.php` | `GET ?action=list`<br>`POST ?action=save\|delete` | `requireAdmin` | Quản lý phim và tải lên ảnh poster |
| `api/admin/rooms.php` | `GET ?action=list`<br>`POST ?action=save\|delete` | `requireAdmin` | Quản lý phòng chiếu và sinh sơ đồ ghế |
| `api/admin/showtimes.php` | `GET ?action=list`<br>`POST ?action=save\|delete\|reseed_dates` | `requireAdmin` | Xếp lịch chiếu chống trùng phòng & làm mới lịch mẫu 7 ngày |
| `api/admin/prices.php` | `GET ?action=list`<br>`POST ?action=update` | `requireAdmin` | Xem và lưu bảng giá 12 mức |
| `api/admin/users.php` | `GET ?action=list`<br>`POST ?action=set_active\|set_role` | `requireAdmin` | Tìm kiếm/phân trang người dùng, khóa/mở khóa, cấp/hạ quyền Admin |
| `api/concurrency_test.php` | `GET ?action=targets`<br>`POST` (hoặc CLI) | `requireAdmin` | Thực thi kịch bản kiểm thử 2 giao dịch tranh cùng 1 ghế |

**Các mã trạng thái HTTP chính:**
- `200 OK` / `201 Created`: Xử lý thành công.
- `400 Bad Request`: Tham số truy vấn thiếu/sai hoặc mật khẩu hiện tại không đúng khi đổi mật khẩu.
- `401 Unauthorized`: Chưa đăng nhập hoặc sai email/mật khẩu đăng nhập.
- `403 Forbidden`: Tài khoản đã bị khóa, không đủ quyền Admin, truy cập vé của người khác, hoặc thiếu/sai `X-CSRF-Token` (`CSRF_INVALID`).
- `404 Not Found`: Không tìm thấy phim, suất chiếu, mã vé hoặc người dùng.
- `405 Method Not Allowed`: Gọi sai phương thức HTTP (`GET` thay vì `POST` hoặc ngược lại).
- `409 Conflict`: Ghế vừa có người khác giữ/đặt trước, hết hạn giữ ghế 5 phút lúc bấm thanh toán, trùng email đăng ký, trùng lịch phòng chiếu, hoặc vi phạm quy tắc bảo vệ Admin cuối cùng.
- `422 Unprocessable Entity`: Dữ liệu đầu vào không hợp lệ (họ tên, SĐT, độ dài mật khẩu, hoặc hủy vé khi còn dưới 120 phút trước giờ chiếu).
- `429 Too Many Requests`: Nhập sai mật khẩu hiện tại quá 5 lần liên tiếp trong phiên khi đổi mật khẩu (tạm chờ 60 giây).

---

## 5. Hướng Dẫn Cài Đặt & Chạy Dự Án

### Bước 1: Yêu cầu môi trường
- **XAMPP** (hoặc WAMP / Laragon) có **PHP >= 8.0** (bật `pdo_mysql`, `fileinfo`, `mbstring`) và **MySQL >= 5.7 / MariaDB >= 10.4**.
- Cấu hình kết nối mặc định trong `includes/db.php`: `DB_HOST = 127.0.0.1`, `DB_PORT = 3306`, `DB_NAME = cinego`, `DB_USER = root`, `DB_PASS = ""`.

### Bước 2: Khởi tạo CSDL & nạp dữ liệu mẫu
Mở terminal/PowerShell tại `<thư mục dự án>` (sau khi đã bật MySQL) và chạy:

```powershell
# 1. Tạo cấu trúc 9 bảng (database/schema.sql)
Get-Content .\database\schema.sql -Encoding UTF8 | mysql -u root --default-character-set=utf8mb4

# 2. Nạp dữ liệu mẫu ban đầu (database/seed.sql)
Get-Content .\database\seed.sql -Encoding UTF8 | mysql -u root --default-character-set=utf8mb4 cinego
```
*(Nếu chưa thêm `mysql` vào biến môi trường `PATH` trên Windows XAMPP, thay `mysql` bằng `C:\xampp\mysql\bin\mysql.exe`, hoặc nhập lần lượt `database/schema.sql` rồi `database/seed.sql` trong giao diện `phpMyAdmin`).*

### Bước 3: Làm mới lịch chiếu mẫu trước buổi demo (`reseed_dates.php`)
Để đảm bảo cả 7 ngày tới đều có tối thiểu **3 suất/phim/ngày** và ngày **Hôm nay** luôn có suất mở bán bắt đầu sau thời điểm hiện tại ít nhất 30 phút (không làm ảnh hưởng các vé đã đặt), chạy lệnh:

```powershell
php database/reseed_dates.php
```
*(Hoặc đăng nhập trang Admin -> mục **4. Quản lý Suất chiếu** -> nhấn nút **"Dời lịch mẫu về tuần hiện tại"**).*

### Bước 4: Khởi chạy Web Server (Chọn 1 trong 2 cách)

#### Cách 1: Chạy bằng Apache của XAMPP
1. Đặt `<thư mục dự án>` vào trong thư mục `htdocs` của XAMPP (ví dụ đặt tên thư mục là `cinego`).
2. Bật **Apache** trong XAMPP Control Panel (cổng `80` mặc định, hoặc `8080` nếu máy bạn đổi cổng Apache).
3. Truy cập trên trình duyệt:
   - Trang khách hàng: `http://localhost/cinego/public/index.html` *(hoặc `http://localhost:8080/cinego/public/index.html`)*
   - Trang quản trị: `http://localhost/cinego/admin/index.html`

#### Cách 2: Chạy nhanh bằng PHP Built-in Server ngay tại `<thư mục dự án>`
```powershell
php -S localhost:8000
```
- Trang khách hàng: `http://localhost:8000/public/index.html`
- Trang quản trị: `http://localhost:8000/admin/index.html`
*(Dự án cũng có sẵn các stub trong `public/api/` và `public/admin/` nên nếu chạy `php -S localhost:8000 -t public` thì truy cập trực tiếp tại `http://localhost:8000/index.html` và `http://localhost:8000/admin/`).*

---

## 6. Tài Khoản Mẫu Phục Vụ Kiểm Thử (Theo `database/seed.sql`)

| Vai trò | Họ và tên | Email đăng nhập | Số điện thoại | Mật khẩu |
| :--- | :--- | :--- | :--- | :--- |
| **Quản trị viên (`admin`)** | Quản Trị Viên CineGo | `admin@cinego.vn` | `0905000111` | `123456` |
| **Thành viên 1 (`member`)** | Nguyễn Minh Hưng | `minhhung@cinego.vn` | `0905123456` | `123456` |
| **Thành viên 2 (`member`)** | Trần Gia Huy | `giahuy@cinego.vn` | `0905654321` | `123456` |

---

## 7. Cơ Chế Chống Đặt Trùng Ghế (Theo Đúng Mã Nguồn `includes/seat_service.php`)

Hệ thống kết hợp **3 lớp bảo vệ đồng thời** trên InnoDB:
1. **Giữ ghế tạm thời (`holdSeatWithTransaction`):**
   - Mở `PDO::beginTransaction()`.
   - Thực hiện `SELECT ... FOR UPDATE` trên dòng ghế vật lý (`seats` kết hợp `showtimes`, `rooms`, `movies`) để tuần tự hóa mọi yêu cầu chạm vào cùng chiếc ghế đó tại cùng một thời điểm.
   - Kiểm tra ghế chưa tồn tại trong `booking_seats`, sau đó kiểm tra `seat_holds` (nếu có bản ghi cũ đã quá hạn `expires_at <= NOW()` thì xóa ngay tại chỗ; nếu còn hạn của người khác thì `rollBack()` và trả `409`).
   - Ghi mới/gia hạn dòng `seat_holds` với hạn `DATE_ADD(NOW(), INTERVAL 300 SECOND)` và `commit()`. Bảng `seat_holds` có khóa `UNIQUE KEY uq_hold_showtime_seat (showtime_id, seat_id)` làm chốt chặn thứ hai.
2. **Xác nhận đặt vé (`confirmBookingWithTransaction`):**
   - Mở `Transaction`, khóa `showtimes ... FOR UPDATE`, sau đó khóa toàn bộ các dòng `seat_holds` còn hạn của chính người dùng theo thứ tự `ORDER BY s.id ASC FOR UPDATE` (sắp xếp tăng dần theo `seat_id` để chống **Deadlock** khi nhiều giao dịch khóa nhiều ghế giao nhau).
   - Đối chiếu danh sách `expectedSeatIds` trên hộp thoại với danh sách ghế thực tế còn hạn trong DB; nếu lệch hoặc đã hết hạn 5 phút thì dừng an toàn (`409`).
   - Tính lại đơn giá từng ghế trực tiếp từ bảng `price_rules` trên máy chủ (`calculatePrice`), tạo đơn `bookings`, chèn từng ghế vào `booking_seats` và xóa `seat_holds` trước khi `commit()`.
3. **Chốt chặn vật lý cuối cùng tại CSDL (`database/schema.sql`):**
   - Bảng `booking_seats` có ràng buộc `UNIQUE KEY uq_booked_showtime_seat (showtime_id, seat_id)`. Ngay cả trong tình huống cực đoan nhất, CSDL từ chối bản ghi trùng với mã `SQLSTATE 23000`, được bắt lại để `rollBack()` và trả `HTTP 409`.
   - Khi khách hủy vé hợp lệ (`cancelBookingWithTransaction`, còn `>= 120` phút trước giờ chiếu), đơn vé đổi sang `status = 'cancelled'` (lưu giữ mã ghế lịch sử trong `bookings.seat_snapshot`) và xóa dòng tương ứng khỏi `booking_seats` để ghế lập tức mở trống lại cho khách khác.

---

## 8. Hạn Chế Đã Biết & Hướng Phát Triển

### Hạn chế hiện tại (Phạm vi Đồ án cơ sở)
- **Thanh toán mô phỏng & dữ liệu giả định:** Toàn bộ danh mục phim, địa chỉ rạp (`123 Đường Bạch Đằng, Quận Hải Châu, TP. Đà Nẵng`) và bước thanh toán QR/MoMo/ATM là mô phỏng phục vụ học tập, không kết nối cổng thanh toán ngân hàng thật.
- **Chưa có luồng quên mật khẩu qua Email/OTP:** Người dùng quên mật khẩu hiện chưa thể tự đặt lại qua email do dự án chạy thuần offline không cấu hình SMTP ngoài.
- **Đồng bộ sơ đồ ghế dùng HTTP Polling 3 giây:** Đủ mượt và ổn định cho quy mô đồ án PHP/MySQL thuần trên XAMPP, nhưng tốn băng thông hơn so với kết nối hai chiều liên tục khi lượng truy cập lớn.
- **Giới hạn dò mật khẩu theo phiên:** Chức năng đổi mật khẩu đã giới hạn theo phiên làm việc; chưa tách bảng lưu vết đăng nhập sai theo địa chỉ IP toàn cục để giữ gọn cấu trúc 9 bảng hiện hữu.

### Hướng phát triển tiếp theo
- Tích hợp cổng thanh toán Sandbox thực tế (VNPay / MoMo / PayOS) kèm Webhook đối soát tự động.
- Nâng cấp đồng bộ sơ đồ ghế lên **WebSocket** hoặc **Server-Sent Events (SSE)**.
- Bổ sung gửi vé điện tử và khôi phục mật khẩu qua hàng đợi Email (SMTP), cùng bảng kiểm soát tần suất đăng nhập theo IP.
