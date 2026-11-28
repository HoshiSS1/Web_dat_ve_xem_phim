# 🎬 CineGo Đà Nẵng — Hệ Thống Đặt Vé Xem Phim Trực Tuyến

Đồ án cơ sở ngành Công nghệ Thông tin: **Website đặt vé xem phim CineGo Đà Nẵng** xây dựng bằng **HTML5, CSS3, JavaScript thuần (Fetch API)** kết hợp **PHP 8 thuần (PDO)** và **MySQL (InnoDB, utf8mb4)**.

Dự án tập trung giải quyết bài toán cốt lõi của hệ thống bán vé thời gian thực: **Giữ ghế tạm thời 5 phút (`seat_holds`)** và **Chống đặt trùng ghế (Concurrency Control / Race Condition)** bằng `TRANSACTION` + `SELECT ... FOR UPDATE` + ràng buộc `UNIQUE KEY` ở tầng cơ sở dữ liệu.

---

## 📌 1. Tính Năng Chính Theo Nhóm Người Dùng

### 👤 Khách (Guest - Chưa đăng nhập)
- Xem trang chủ với banner phim nổi bật, danh sách phim **Đang chiếu** và **Sắp chiếu**.
- Tìm kiếm phim theo tên/thể loại, lọc phim theo trạng thái.
- Xem chi tiết phim (poster, mô tả, thời lượng, thể loại, đạo diễn, giới hạn tuổi).
- Lọc suất chiếu theo ngày (7 ngày tới); **tự động ẩn các suất chiếu đã qua giờ** (`start_time > NOW()`).
- Đăng ký tài khoản mới và đăng nhập.

### 🎟️ Thành viên (Member - Đã đăng nhập)
- Xem sơ đồ ghế trực quan theo từng phòng chiếu (ghế **Thường**, **VIP**, **Đôi Sweetbox**) với 3 trạng thái: **Trống**, **Đang được giữ**, **Đã đặt**.
- Bấm chọn/bỏ chọn ghế để **giữ ghế tạm thời trong 5 phút** (đồng hồ đếm ngược trực tiếp trên giao diện, tự động cập nhật trạng thái ghế qua cơ chế **Polling mỗi 3 giây**).
- Tự động tính giá vé theo **Loại ghế** (`standard`, `vip`, `couple`) × **Khung giờ chiếu** (`morning`, `afternoon`, `evening`, `weekend`).
- Thanh toán mô phỏng (100% giả lập phục vụ đồ án: Ví MoMo, VNPAY QR, Thẻ ATM nội địa) trong **1 Transaction nguyên tử**.
- Nhận vé điện tử (E-Ticket) kèm mã đặt vé duy nhất (`CG-YYYYMMDD-XXXXXX`) và mã QR mô phỏng.
- Xem lịch sử **Vé của tôi** và **Hủy vé trực tuyến** (chỉ cho phép hủy khi còn cách giờ chiếu ít nhất **2 tiếng**, tự động giải phóng ghế về trạng thái trống).

### 🛠️ Quản trị viên (Admin)
- **Dashboard thống kê:** Tổng doanh thu, số đơn thành công, tổng vé bán ra, số suất chiếu sắp tới; biểu đồ cột doanh thu theo ngày và biểu đồ thanh ngang doanh thu theo phim; bảng tra cứu vé đã bán có bộ lọc.
- **Quản lý phim (CRUD):** Thêm, sửa, xóa phim; hỗ trợ **upload file ảnh Poster** (kiểm tra MIME type thực tế bằng `finfo_file` và giới hạn kích thước $\le 2\text{MB}$).
- **Quản lý phòng chiếu (CRUD):** Tạo phòng chiếu mới và **tự động sinh sơ đồ ghế** (Thường / VIP / Đôi); chỉ cho phép sửa sơ đồ khi phòng chưa có vé bán hoặc xóa phòng khi chưa có suất chiếu.
- **Quản lý suất chiếu (CRUD):** Lên lịch chiếu mới kèm thuật toán **chặn xếp trùng giờ trong cùng một phòng chiếu** (tính cả 15 phút nghỉ dọn vệ sinh phòng).
- **Quản lý bảng giá (`price_rules`):** Cập nhật trực tiếp ma trận 12 mức giá (3 loại ghế × 4 khung giờ).

---

## 🗂️ 2. Cấu Trúc Thư Mục Dự Án

```text
do_an_co_so_2/
├── admin/                        # Giao diện Quản trị viên (Admin Panel)
│   ├── index.html                # Trang Dashboard & CRUD (Phim, Phòng, Suất chiếu, Giá vé, Vé đã bán)
│   └── admin.js                  # Logic JS gọi API Admin, vẽ biểu đồ CSS và xử lý Form/Upload
├── api/                          # Các RESTful-like JSON API viết bằng PHP 8 thuần
│   ├── admin/                    # Các API dành riêng cho Admin (bảo vệ bởi requireAdmin + CSRF)
│   │   ├── movies.php            # CRUD phim + Upload poster an toàn
│   │   ├── prices.php            # Xem & cập nhật ma trận 12 quy tắc giá vé
│   │   ├── rooms.php             # CRUD phòng chiếu + Tự động sinh sơ đồ ghế
│   │   ├── showtimes.php         # CRUD suất chiếu + Kiểm tra chống trùng lịch phòng chiếu
│   │   └── stats.php             # Thống kê doanh thu theo ngày/phim & Danh sách vé đã bán
│   ├── auth.php                  # API Đăng ký, Đăng nhập, Đăng xuất, Lấy session hiện tại (me)
│   ├── bookings.php              # API Xác nhận đặt vé, Chi tiết vé, Vé của tôi, Hủy vé (>= 2h)
│   ├── concurrency_test.php      # API mô phỏng 2 người dùng cùng tranh 1 ghế (kiểm thử Race Condition)
│   ├── movies.php                # API Danh sách phim & Chi tiết phim cho khách
│   ├── seats.php                 # API Sơ đồ ghế, Giữ ghế 5 phút (hold), Nhả ghế (release), Cleanup
│   └── showtimes.php             # API Lọc suất chiếu theo ngày & phim (ẩn suất chiếu đã qua)
├── database/                     # Kịch bản Cơ sở dữ liệu MySQL
│   ├── schema.sql                # Tạo CSDL cinego và 9 bảng (InnoDB, utf8mb4, Foreign Keys, Unique Indexes)
│   ├── seed.sql                  # Dữ liệu mẫu: 3 tài khoản, 10 phim hư cấu, 3 phòng (144 ghế), 12 mức giá, suất chiếu 7 ngày
│   └── reseed_dates.php          # Script dời lịch các suất chiếu mẫu (chưa bán vé) về tuần hiện tại (GET_LOCK + Transaction)
├── includes/                     # Thư viện lõi dùng chung phía Server
│   ├── auth.php                  # Quản lý Session, CSRF Token, requireLogin(), requireAdmin()
│   ├── cleanup_holds.php         # Script dọn dẹp ghế giữ quá hạn (chạy qua CLI hoặc HTTP)
│   ├── db.php                    # Kết nối PDO Singleton (ERRMODE_EXCEPTION, EMULATE_PREPARES = false)
│   ├── helpers.php               # Hàm trả JSON, lọc dữ liệu đầu vào, chống XSS, xác định khung giờ
│   └── seat_service.php          # Trái tim xử lý: Giữ ghế, Tính giá, Đặt vé, Hủy vé bằng Transaction + FOR UPDATE
├── public/                       # Giao diện người dùng (Khách & Thành viên)
│   ├── assets/
│   │   ├── css/style.css         # Giao diện rạp phim Dark Mode hiện đại, Responsive (Grid/Flexbox)
│   │   ├── images/posters/       # Thư mục lưu ảnh poster phim upload lên
│   │   └── js/
│   │       ├── api.js            # Wrapper Fetch API tự động đính kèm Session Cookie & CSRF Token
│   │       ├── app.js            # Logic trang chủ, danh sách phim, chi tiết phim & lọc suất chiếu
│   │       ├── auth.js           # Logic đăng nhập, đăng ký, cập nhật Header người dùng
│   │       ├── booking.js        # Logic sơ đồ ghế, đếm ngược 5 phút, polling 3s, thanh toán mô phỏng
│   │       └── my_tickets.js     # Logic trang Vé của tôi & Hủy vé trực tuyến
│   ├── booking.html              # Trang chọn ghế trên sơ đồ phòng chiếu & giữ ghế 5 phút
│   ├── concurrency-test.html     # Trang Phòng thí nghiệm kiểm thử 2 người đặt trùng 1 ghế
│   ├── index.html                # Trang chủ CineGo Đà Nẵng
│   ├── login.html                # Trang Đăng nhập / Đăng ký (chuyển tab)
│   ├── movie.html                # Trang Chi tiết phim & Lịch chiếu theo ngày
│   ├── movies.html               # Trang Danh sách toàn bộ phim & Bộ lọc tìm kiếm
│   ├── my-tickets.html           # Trang Lịch sử "Vé của tôi" & Hủy vé
│   └── ticket-result.html        # Trang Vé điện tử (E-Ticket) sau khi thanh toán thành công
└── README.md                     # Tài liệu hướng dẫn cài đặt và chạy dự án
```

---

## ⚙️ 3. Yêu Cầu Hệ Thống

- **XAMPP** (hoặc WAMP / Laragon) tích hợp:
  - **PHP** $\ge 8.0$ (bật extension `pdo_mysql`, `fileinfo`, `mbstring`).
  - **MySQL** $\ge 5.7$ hoặc **MariaDB** $\ge 10.4$ (hỗ trợ `InnoDB` và `utf8mb4`).
- Trình duyệt web hiện đại (Google Chrome, Microsoft Edge, Firefox).

---

## 🚀 4. Hướng Dẫn Cài Đặt Và Chạy Dự Án

### Bước 1: Khởi động MySQL trong XAMPP
1. Mở **XAMPP Control Panel**.
2. Nhấn **Start** tại dịch vụ **MySQL** (và **Apache** nếu chạy qua `htdocs`).

### Bước 2: Khởi tạo Cơ sở dữ liệu (`schema.sql` & `seed.sql`)
Bạn có thể nạp CSDL bằng **1 trong 2 cách** sau:

#### Cách A: Dùng dòng lệnh (Nhanh nhất - Khuyên dùng)
Mở **PowerShell** hoặc **Command Prompt** tại thư mục gốc của project (`d:\minh_hung\MH_DaiHoc\c++\do_an_co_so_2`) và chạy:

```powershell
# 1. Tạo cấu trúc bảng (database/schema.sql)
Get-Content .\database\schema.sql -Encoding UTF8 | C:\xampp\mysql\bin\mysql.exe -u root --default-character-set=utf8mb4

# 2. Nạp dữ liệu mẫu (database/seed.sql)
Get-Content .\database\seed.sql -Encoding UTF8 | C:\xampp\mysql\bin\mysql.exe -u root --default-character-set=utf8mb4 cinego
```

#### Cách B: Dùng giao diện phpMyAdmin
1. Truy cập `http://localhost/phpmyadmin`.
2. Chọn tab **Import** -> Chọn file `database/schema.sql` -> Nhấn **Import** (file sẽ tự tạo CSDL `cinego`).
3. Tiếp tục chọn CSDL `cinego` -> Chọn tab **Import** -> Chọn file `database/seed.sql` -> Nhấn **Import**.

> **Lưu ý cấu hình kết nối DB:** Mặc định file `includes/db.php` kết nối tới `host=127.0.0.1`, `dbname=cinego`, `user=root`, `password=""` (trống chuẩn XAMPP). Nếu MySQL của bạn có đặt mật khẩu, hãy chỉnh lại hằng số `DB_PASS` trong `includes/db.php`.
>
> **Làm mới lịch chiếu mẫu sang tuần hiện tại (nếu mở lại dự án sau nhiều ngày):**
> Chạy lệnh `C:\xampp\php\php.exe database/reseed_dates.php` (hoặc bấm nút **"🔄 Dời lịch mẫu về tuần hiện tại"** trong trang Admin -> Quản lý Suất chiếu). Script dùng `GET_LOCK` + Transaction và **chỉ dời các suất chưa có vé bán**, giữ nguyên lịch sử các đơn vé đã đặt.
>
> **Tài khoản đăng nhập mẫu (Mật khẩu chung: `123456`):**
> - **Quản trị viên (Admin):** `admin@cinego.vn` / `123456`
> - **Thành viên 1 (Member):** `minhhung@cinego.vn` / `123456`
> - **Thành viên 2 (Member):** `giahuy@cinego.vn` / `123456`

---

### Bước 3: Chạy Web Server

Dự án hỗ trợ tự động nhận diện đường dẫn tương đối (`../api`), nên bạn có thể chạy theo **Cách 1 (PHP Built-in Server)** hoặc **Cách 2 (Apache htdocs)**:

#### Cách 1: Chạy trực tiếp bằng PHP Built-in Server của XAMPP (Không cần copy thư mục)
Mở PowerShell tại thư mục gốc `d:\minh_hung\MH_DaiHoc\c++\do_an_co_so_2` và chạy:

```powershell
C:\xampp\php\php.exe -S localhost:8000
```

Sau đó mở trình duyệt tại các địa chỉ:
- **Trang chủ Khách & Thành viên:** `http://localhost:8000/public/index.html`
- **Trang Quản trị viên (Admin):** `http://localhost:8000/admin/index.html`
- **Trang Kiểm thử Đặt trùng ghế (Concurrency Lab):** `http://localhost:8000/public/concurrency-test.html`

#### Cách 2: Chạy qua Apache của XAMPP (`C:\xampp\htdocs`)
1. Copy (hoặc tạo symbolic link) thư mục dự án vào `C:\xampp\htdocs\cinego`.
2. Bật **Apache** trong XAMPP Control Panel.
3. Mở trình duyệt tại:
   - **Trang chủ:** `http://localhost/cinego/public/index.html`
   - **Trang Admin:** `http://localhost/cinego/admin/index.html`
   - **Trang Kiểm thử Đặt trùng ghế:** `http://localhost/cinego/public/concurrency-test.html`

---

## 🔑 5. Tài Khoản Mẫu Để Kiểm Thử (Seed Accounts)

Tất cả các tài khoản mẫu trong `database/seed.sql` đều sử dụng chung mật khẩu: **`123456`** (đã được băm chuẩn `bcrypt` bằng `password_hash`).

| Vai trò | Họ và tên | Email đăng nhập | Mật khẩu | Mục đích kiểm thử |
| :--- | :--- | :--- | :--- | :--- |
| **Quản trị viên (Admin)** | Quản Trị Viên CineGo | `admin@cinego.vn` | `123456` | Đăng nhập trang Admin (`/admin/index.html`), CRUD phim/phòng/suất chiếu/bảng giá, xem biểu đồ doanh thu |
| **Thành viên 1 (Member)** | Nguyễn Minh Hưng | `minhhung@cinego.vn` | `123456` | Chọn ghế, giữ ghế 5 phút, đặt vé, xem "Vé của tôi", hủy vé, đóng vai User A trong bài test trùng ghế |
| **Thành viên 2 (Member)** | Trần Gia Huy | `giahuy@cinego.vn` | `123456` | Mở ở trình duyệt ẩn danh (Incognito) để test giữ ghế thời gian thực và đóng vai User B trong bài test trùng ghế |

---

## 🧪 6. Hướng Dẫn Kiểm Thử Các Kịch Bản Quan Trọng Khi Bảo Vệ Đồ Án

1. **Kiểm thử Giữ ghế 5 phút & Đồng bộ thời gian thực (Polling):**
   - Mở 2 cửa sổ trình duyệt song song: Cửa sổ 1 đăng nhập `minhhung@cinego.vn`, Cửa sổ 2 (Ẩn danh) đăng nhập `giahuy@cinego.vn`.
   - Cùng vào 1 suất chiếu. Khi Minh Hưng bấm chọn ghế `B3`, trên màn hình Minh Hưng ghế `B3` đổi sang màu **Xanh dương (Đang chọn)** kèm đồng hồ đếm ngược `05:00`.
   - Chỉ sau tối đa 3 giây (hoặc bấm giữ), trên màn hình Gia Huy ghế `B3` đổi sang màu **Vàng cam (Người khác đang giữ)** và bị khóa không cho bấm.
2. **Kiểm thử Tự động nhả ghế khi hết hạn 5 phút:**
   - Có thể chạy lệnh CLI để kiểm tra script dọn dẹp định kỳ:
     ```powershell
     C:\xampp\php\php.exe includes/cleanup_holds.php
     ```
3. **Kiểm thử Chống đặt trùng ghế (Race Condition / Concurrency Test):**
   - Mở trang `public/concurrency-test.html`, chọn kịch bản **1. Tranh giữ ghế (`hold_race`)** hoặc **2. Tranh thanh toán (`confirm_race`)** và nhấn **Chạy Mô Phỏng**.
   - Hoặc chạy qua CLI:
     ```powershell
     C:\xampp\php\php.exe api/concurrency_test.php
     ```
   - Kết quả luôn đảm bảo: **1 người thành công (`HTTP 200`), 1 người bị từ chối rõ ràng (`HTTP 409 Conflict`)**, trong CSDL chỉ có duy nhất 1 bản ghi.

