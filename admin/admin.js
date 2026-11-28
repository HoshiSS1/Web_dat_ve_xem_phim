/**
 * ============================================================================
 * TÊN FILE: admin/admin.js
 * MỤC ĐÍCH: Điều khiển toàn bộ nghiệp vụ phía Client cho trang Quản trị viên
 *           (admin/index.html):
 *           1. Kiểm tra phiên đăng nhập Admin; nếu không đủ quyền thì chuyển hướng.
 *           2. Vẽ KPI Dashboard & 2 Biểu đồ Doanh thu (Theo ngày / Theo phim) bằng CSS.
 *           3. CRUD Phim (tích hợp kiểm tra file Poster JPG/PNG/WEBP <= 2MB ở Client).
 *           4. CRUD Phòng chiếu & tự động sinh sơ đồ ghế.
 *           5. CRUD Suất chiếu & hiển thị cảnh báo nếu trùng giờ phòng chiếu.
 *           6. Quản lý Bảng giá vé 12 mức (Loại ghế x Khung giờ).
 *           7. Xem & Lọc Danh sách vé đã bán theo Ngày chiếu / Phim / Trạng thái.
 * AI GỌI FILE NÀY: Được nhúng trong file admin/index.html.
 * ============================================================================
 */

document.addEventListener('DOMContentLoaded', async () => {
    const e = CineGoAPI.escapeHtml;
    const alertBox = document.getElementById('adminGlobalAlert');
    const publicRoot = window.CINEGO_PUBLIC_ROOT || '../public/';

    // Biến lưu đệm danh sách phim, phòng chiếu và trang người dùng hiện tại
    let cachedMovies = [];
    let cachedRooms = [];
    let currentUsersPage = 1;

    // Gắn sự kiện chuyển đổi giữa các Tab Quản trị ngay khi DOM sẵn sàng
    document.querySelectorAll('#adminTabsNav .admin-tab-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('#adminTabsNav .admin-tab-btn').forEach((b) => b.classList.remove('active'));
            document.querySelectorAll('.admin-panel').forEach((p) => p.classList.remove('active'));

            btn.classList.add('active');
            const targetId = btn.getAttribute('data-panel');
            const panel = document.getElementById(targetId);
            if (panel) panel.classList.add('active');
        });
    });

    // Bước 1: Đồng bộ phiên đăng nhập và kiểm tra quyền Admin
    const user = await CineGoAPI.syncSession();
    if (!user || user.role !== 'admin') {
        alert('Trang này dành cho Quản trị viên. Mời bạn đăng nhập bằng tài khoản quản trị (admin@cinego.vn).');
        window.location.href = publicRoot + 'login.html?return_url=' + encodeURIComponent('../admin/index.html');
        return;
    }

    // Thiết lập ngày mặc định cho form thêm phim và thêm suất chiếu
    const todayStr = new Date().toISOString().slice(0, 10);
    document.getElementById('movieReleaseDate').value = todayStr;
    document.getElementById('showtimeStartTime').value = `${todayStr}T19:30`;

    // Bước 3: Tải toàn bộ dữ liệu khởi tạo cho Dashboard và các bảng
    await Promise.all([
        loadDashboardStats(),
        loadAdminMovies(),
        loadAdminRooms(),
        loadAdminShowtimes(),
        loadAdminPrices(),
        loadAdminBookings(),
        loadAdminUsers(1)
    ]);

    function formatCurrency(amount) {
        return Number(amount || 0).toLocaleString('vi-VN') + ' đ';
    }

    function showGlobalAlert(message, type = 'success') {
        alertBox.textContent = message;
        alertBox.className = `alert-box show ${type === 'success' ? 'alert-success' : 'alert-error'}`;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function resolvePosterSrc(posterUrl) {
        if (!posterUrl) return publicRoot + 'assets/img/no-poster.png';
        if (posterUrl.startsWith('http://') || posterUrl.startsWith('https://')) {
            return posterUrl;
        }
        return publicRoot + posterUrl.replace(/^\/+/, '');
    }

    /* ========================================================================
     * 1. DASHBOARD KPI & BIỂU ĐỒ DOANH THU BẰNG CSS (api/admin/stats.php)
     * ======================================================================== */
    async function loadDashboardStats() {
        const res = await CineGoAPI.request('admin/stats.php?action=overview');
        if (!res.success) return;

        const kpi = res.data.kpi || {};
        const byDate = res.data.revenue_by_date || [];
        const byMovie = res.data.revenue_by_movie || [];

        document.getElementById('kpiTotalRevenue').textContent = formatCurrency(kpi.total_revenue);
        document.getElementById('kpiPaidOrders').textContent =
            `${Number(kpi.paid_bookings_count)} đơn (Hủy: ${Number(kpi.cancelled_bookings_count)})`;
        document.getElementById('kpiSeatsSold').textContent = `${Number(kpi.total_seats_sold)} ghế`;
        document.getElementById('kpiMoviesMembers').textContent =
            `${Number(kpi.active_movies_count)} phim / ${Number(kpi.total_members_count)} TV`;

        // Vẽ Biểu đồ 1: Doanh thu theo Ngày chiếu bằng CSS Bar
        const chartDateEl = document.getElementById('chartRevenueByDate');
        if (byDate.length === 0) {
            chartDateEl.innerHTML = '<div style="color: var(--text-secondary);">Chưa có dữ liệu doanh thu theo ngày.</div>';
        } else {
            const maxDateRev = Math.max(...byDate.map((d) => d.revenue), 1);
            chartDateEl.innerHTML = byDate.map((item) => {
                const percent = Math.max(6, Math.round((item.revenue / maxDateRev) * 100));
                return `
                    <div class="css-bar-item">
                        <div class="css-bar-header">
                            <span><strong>${e(CineGoAPI.formatDateVi(item.date_label))}</strong> (${Number(item.orders_count)} đơn)</span>
                            <strong style="color: var(--accent-gold);">${formatCurrency(item.revenue)}</strong>
                        </div>
                        <div class="css-bar-track">
                            <div class="css-bar-fill" style="width: ${percent}%;"></div>
                        </div>
                    </div>
                `;
            }).join('');
        }

        // Vẽ Biểu đồ 2: Doanh thu theo Bộ phim bằng CSS Bar
        const chartMovieEl = document.getElementById('chartRevenueByMovie');
        const maxMovieRev = Math.max(...byMovie.map((m) => m.revenue), 1);
        chartMovieEl.innerHTML = byMovie.map((m) => {
            const percent = m.revenue > 0 ? Math.max(6, Math.round((m.revenue / maxMovieRev) * 100)) : 2;
            return `
                <div class="css-bar-item">
                    <div class="css-bar-header">
                        <span><strong>${e(m.movie_title)}</strong> (${Number(m.seats_sold)} ghế)</span>
                        <strong style="color: #34d399;">${formatCurrency(m.revenue)}</strong>
                    </div>
                    <div class="css-bar-track">
                        <div class="css-bar-fill green" style="width: ${percent}%;"></div>
                    </div>
                </div>
            `;
        }).join('');
    }

    /* ========================================================================
     * 2. QUẢN LÝ PHIM & UPLOAD POSTER (api/admin/movies.php)
     * ======================================================================== */
    async function loadAdminMovies() {
        const res = await CineGoAPI.request('admin/movies.php?action=list');
        if (!res.success) return;

        cachedMovies = res.data.movies || [];
        const tbody = document.getElementById('adminMoviesTableBody');

        tbody.innerHTML = cachedMovies.map((m) => `
            <tr>
                <td>#${Number(m.id)}</td>
                <td>
                    <img
                        src="${e(resolvePosterSrc(m.poster_url))}"
                        alt="${e(m.title)}"
                        style="width: 44px; height: 64px; object-fit: cover; border-radius: 6px;"
                        onerror="this.onerror=null;this.src='${e(publicRoot)}assets/img/no-poster.png';"
                    >
                </td>
                <td>
                    <strong>${e(m.title)}</strong>
                    <div style="font-size: 0.78rem; color: var(--text-secondary);">
                        ${e(m.genre)} • Độ tuổi: <strong>${e(m.age_rating)}</strong>
                    </div>
                </td>
                <td>${Number(m.duration_minutes)} phút</td>
                <td><span class="status-ribbon ${e(m.status)}" style="position: static;">${e(m.status)}</span></td>
                <td>${Number(m.total_showtimes)} suất</td>
                <td>
                    <div style="display: flex; gap: 6px;">
                        <button type="button" class="btn btn-outline btn-sm btn-edit-movie" data-id="${Number(m.id)}">Sửa</button>
                        <button type="button" class="btn btn-danger btn-sm btn-del-movie" data-id="${Number(m.id)}">Xóa</button>
                    </div>
                </td>
            </tr>
        `).join('');

        // Cập nhật các ô <select> chọn phim ở tab Suất chiếu và tab Lọc vé
        populateMovieSelects();

        tbody.querySelectorAll('.btn-edit-movie').forEach((btn) => {
            btn.addEventListener('click', () => {
                const movie = cachedMovies.find((x) => x.id === Number(btn.getAttribute('data-id')));
                if (!movie) return;
                document.getElementById('movieFormTitle').textContent = `Sửa Phim #${movie.id}`;
                document.getElementById('movieId').value = movie.id;
                document.getElementById('movieTitle').value = movie.title;
                document.getElementById('movieGenre').value = movie.genre;
                document.getElementById('movieDuration').value = movie.duration_minutes;
                document.getElementById('movieAgeRating').value = movie.age_rating;
                document.getElementById('movieDirector').value = movie.director;
                document.getElementById('movieReleaseDate').value = movie.release_date;
                document.getElementById('movieCast').value = movie.cast_members;
                document.getElementById('movieStatus').value = movie.status;
                document.getElementById('moviePosterUrl').value = movie.poster_url;
                const trailerInput = document.getElementById('movieTrailerUrl');
                if (trailerInput) trailerInput.value = movie.trailer_url || '';
                document.getElementById('movieDescription').value = movie.description;
            });
        });

        tbody.querySelectorAll('.btn-del-movie').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const id = Number(btn.getAttribute('data-id'));
                if (!window.confirm(`Bạn có chắc muốn xóa bộ phim #${id} không?`)) return;

                const delRes = await CineGoAPI.request('admin/movies.php?action=delete', {
                    method: 'POST',
                    body: { id }
                });
                showGlobalAlert(delRes.message, delRes.success ? 'success' : 'error');
                await loadAdminMovies();
                await loadDashboardStats();
            });
        });
    }

    function populateMovieSelects() {
        const showtimeMovieSelect = document.getElementById('showtimeMovieId');
        const bookingFilterMovie = document.getElementById('bookingFilterMovie');

        if (showtimeMovieSelect) {
            showtimeMovieSelect.innerHTML = cachedMovies
                .filter((m) => m.status !== 'ended')
                .map((m) => `<option value="${Number(m.id)}">${e(m.title)} (${Number(m.duration_minutes)} phút)</option>`)
                .join('');
        }

        if (bookingFilterMovie) {
            bookingFilterMovie.innerHTML = `<option value="">Tất cả các phim</option>` +
                cachedMovies.map((m) => `<option value="${Number(m.id)}">${e(m.title)}</option>`).join('');
        }
    }

    // Xử lý submit Form Thêm / Sửa Phim (Kèm kiểm tra file Poster ở Client & chống bấm đúp)
    document.getElementById('adminMovieForm').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const submitBtn = ev.target.querySelector('button[type="submit"]');
        if (submitBtn && submitBtn.disabled) return;

        const fileInput = document.getElementById('moviePosterFile');
        if (fileInput.files && fileInput.files.length > 0) {
            const file = fileInput.files[0];
            const allowedTypes = ['image/jpeg', 'image/png', 'image/webp'];
            if (!allowedTypes.includes(file.type)) {
                showGlobalAlert('Định dạng ảnh không hợp lệ! Chỉ chấp nhận file JPG, PNG hoặc WEBP.', 'error');
                return;
            }
            if (file.size > 2 * 1024 * 1024) {
                showGlobalAlert('Kích thước ảnh vượt quá 2MB! Vui lòng chọn ảnh nhẹ hơn.', 'error');
                return;
            }
        }

        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.classList.add('is-loading');
        }

        const formData = new FormData(ev.target);
        const res = await CineGoAPI.request('admin/movies.php?action=save', {
            method: 'POST',
            body: formData
        });

        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.classList.remove('is-loading');
        }

        showGlobalAlert(res.message, res.success ? 'success' : 'error');
        if (res.success) {
            resetMovieForm();
            await loadAdminMovies();
            await loadDashboardStats();
        }
    });

    function resetMovieForm() {
        document.getElementById('adminMovieForm').reset();
        document.getElementById('movieId').value = '0';
        document.getElementById('movieFormTitle').textContent = '+ Thêm Phim Mới';
        document.getElementById('movieReleaseDate').value = todayStr;
    }

    document.getElementById('btnResetMovieForm').addEventListener('click', resetMovieForm);

    /* ========================================================================
     * 3. QUẢN LÝ PHÒNG CHIẾU (api/admin/rooms.php)
     * ======================================================================== */
    async function loadAdminRooms() {
        const res = await CineGoAPI.request('admin/rooms.php?action=list');
        if (!res.success) return;

        cachedRooms = res.data.rooms || [];
        const tbody = document.getElementById('adminRoomsTableBody');

        tbody.innerHTML = cachedRooms.map((r) => `
            <tr>
                <td>#${Number(r.id)}</td>
                <td><strong>${e(r.name)}</strong></td>
                <td><span class="screen-badge">${e(r.screen_type)}</span></td>
                <td>${Number(r.total_rows)} hàng × ${Number(r.total_cols)} cột (${Number(r.total_seats)} ghế)</td>
                <td>
                    Thường: <strong>${Number(r.standard_seats)}</strong> •
                    VIP: <strong style="color: var(--accent-gold);">${Number(r.vip_seats)}</strong> •
                    Đôi: <strong style="color: #f472b6;">${Number(r.couple_seats)}</strong>
                </td>
                <td>${r.status === 'active'
                    ? '<span class="ticket-status-pill paid">Hoạt động</span>'
                    : '<span class="ticket-status-pill cancelled">Bảo trì</span>'}</td>
                <td>
                    <div style="display: flex; gap: 6px;">
                        <button type="button" class="btn btn-outline btn-sm btn-edit-room" data-id="${Number(r.id)}">Sửa</button>
                        <button type="button" class="btn btn-danger btn-sm btn-del-room" data-id="${Number(r.id)}">Xóa</button>
                    </div>
                </td>
            </tr>
        `).join('');

        // Cập nhật <select> chọn phòng ở tab Suất chiếu
        const showtimeRoomSelect = document.getElementById('showtimeRoomId');
        if (showtimeRoomSelect) {
            showtimeRoomSelect.innerHTML = cachedRooms
                .map((r) => `<option value="${Number(r.id)}">${e(r.name)} (${e(r.screen_type)})</option>`)
                .join('');
        }

        tbody.querySelectorAll('.btn-edit-room').forEach((btn) => {
            btn.addEventListener('click', () => {
                const room = cachedRooms.find((x) => x.id === Number(btn.getAttribute('data-id')));
                if (!room) return;
                document.getElementById('roomFormTitle').textContent = `Sửa Phòng #${room.id}`;
                document.getElementById('roomId').value = room.id;
                document.getElementById('roomName').value = room.name;
                document.getElementById('roomScreenType').value = room.screen_type;
                document.getElementById('roomRows').value = room.total_rows;
                document.getElementById('roomCols').value = room.total_cols;
                document.getElementById('roomStatus').value = room.status;
            });
        });

        tbody.querySelectorAll('.btn-del-room').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const id = Number(btn.getAttribute('data-id'));
                if (!window.confirm(`Xóa phòng chiếu #${id}?`)) return;

                const delRes = await CineGoAPI.request('admin/rooms.php?action=delete', {
                    method: 'POST',
                    body: { id }
                });
                showGlobalAlert(delRes.message, delRes.success ? 'success' : 'error');
                await loadAdminRooms();
            });
        });
    }

    document.getElementById('adminRoomForm').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const submitBtn = ev.target.querySelector('button[type="submit"]');
        if (submitBtn && submitBtn.disabled) return;
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.classList.add('is-loading');
        }

        const body = {
            id: Number(document.getElementById('roomId').value),
            name: document.getElementById('roomName').value.trim(),
            screen_type: document.getElementById('roomScreenType').value,
            total_rows: Number(document.getElementById('roomRows').value),
            total_cols: Number(document.getElementById('roomCols').value),
            status: document.getElementById('roomStatus').value
        };

        const res = await CineGoAPI.request('admin/rooms.php?action=save', {
            method: 'POST',
            body
        });
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.classList.remove('is-loading');
        }
        showGlobalAlert(res.message, res.success ? 'success' : 'error');
        if (res.success) {
            document.getElementById('adminRoomForm').reset();
            document.getElementById('roomId').value = '0';
            document.getElementById('roomFormTitle').textContent = '+ Thêm Phòng Chiếu Mới';
            await loadAdminRooms();
        }
    });

    document.getElementById('btnResetRoomForm').addEventListener('click', () => {
        document.getElementById('adminRoomForm').reset();
        document.getElementById('roomId').value = '0';
        document.getElementById('roomFormTitle').textContent = '+ Thêm Phòng Chiếu Mới';
    });

    /* ========================================================================
     * 4. QUẢN LÝ SUẤT CHIẾU - CHẶN TRÙNG GIỜ (api/admin/showtimes.php)
     * ======================================================================== */
    async function loadAdminShowtimes() {
        const res = await CineGoAPI.request('admin/showtimes.php?action=list');
        if (!res.success) return;

        const showtimes = res.data.showtimes || [];
        const tbody = document.getElementById('adminShowtimesTableBody');

        tbody.innerHTML = showtimes.map((st) => `
            <tr>
                <td>#${Number(st.id)}</td>
                <td><strong>${e(st.movie_title)}</strong></td>
                <td>${e(st.room_name)}</td>
                <td>
                    <strong style="color: var(--accent-gold);">${e(CineGoAPI.formatDateTimeVi(st.start_time))}</strong>
                    <div style="font-size: 0.78rem; color: var(--text-secondary);">~ ${e(String(st.end_time || '').slice(11, 16))}</div>
                </td>
                <td><span class="screen-badge">${e(st.time_slot_label)}</span></td>
                <td><strong>${Number(st.sold_seats)}</strong> ghế</td>
                <td>${st.status === 'scheduled'
                    ? '<span class="ticket-status-pill paid">Mở bán</span>'
                    : '<span class="ticket-status-pill cancelled">Đã hủy</span>'}</td>
                <td>
                    <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                        <a href="${publicRoot}booking.html?showtime_id=${Number(st.id)}" class="btn btn-outline btn-sm">Sơ đồ</a>
                        <button type="button" class="btn btn-outline btn-sm btn-edit-showtime" data-id="${Number(st.id)}">Sửa</button>
                        <button type="button" class="btn btn-danger btn-sm btn-del-showtime" data-id="${Number(st.id)}">Xóa/Hủy</button>
                    </div>
                </td>
            </tr>
        `).join('');

        tbody.querySelectorAll('.btn-edit-showtime').forEach((btn) => {
            btn.addEventListener('click', () => {
                const st = showtimes.find((x) => x.id === Number(btn.getAttribute('data-id')));
                if (!st) return;
                document.getElementById('showtimeFormTitle').textContent = `Sửa Suất Chiếu #${st.id}`;
                document.getElementById('showtimeId').value = st.id;
                document.getElementById('showtimeMovieId').value = st.movie_id;
                document.getElementById('showtimeRoomId').value = st.room_id;
                document.getElementById('showtimeStartTime').value = String(st.start_time).replace(' ', 'T').slice(0, 16);
                document.getElementById('showtimeBasePrice').value = st.base_price;
                document.getElementById('showtimeStatus').value = st.status;
                window.scrollTo({ top: 0, behavior: 'smooth' });
            });
        });

        tbody.querySelectorAll('.btn-del-showtime').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const id = Number(btn.getAttribute('data-id'));
                if (!window.confirm(`Xóa hoặc hủy suất chiếu #${id}?`)) return;

                const delRes = await CineGoAPI.request('admin/showtimes.php?action=delete', {
                    method: 'POST',
                    body: { id }
                });
                showGlobalAlert(delRes.message, delRes.success ? 'success' : 'error');
                await loadAdminShowtimes();
            });
        });
    }

    document.getElementById('adminShowtimeForm').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const submitBtn = ev.target.querySelector('button[type="submit"]');
        if (submitBtn && submitBtn.disabled) return;
        if (submitBtn) {
            submitBtn.disabled = true;
            submitBtn.classList.add('is-loading');
        }

        const body = {
            id: Number(document.getElementById('showtimeId').value),
            movie_id: Number(document.getElementById('showtimeMovieId').value),
            room_id: Number(document.getElementById('showtimeRoomId').value),
            start_time: document.getElementById('showtimeStartTime').value,
            base_price: Number(document.getElementById('showtimeBasePrice').value),
            status: document.getElementById('showtimeStatus').value
        };

        const res = await CineGoAPI.request('admin/showtimes.php?action=save', {
            method: 'POST',
            body
        });
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.classList.remove('is-loading');
        }
        showGlobalAlert(res.message, res.success ? 'success' : 'error');
        if (res.success) {
            await loadAdminShowtimes();
        }
    });

    document.getElementById('btnResetShowtimeForm').addEventListener('click', () => {
        document.getElementById('showtimeId').value = '0';
        document.getElementById('showtimeFormTitle').textContent = '+ Xếp Suất Chiếu Mới';
    });

    const btnReseedDemoDates = document.getElementById('btnReseedDemoDates');
    if (btnReseedDemoDates) {
        btnReseedDemoDates.addEventListener('click', async () => {
            btnReseedDemoDates.disabled = true;
            const res = await CineGoAPI.request('admin/showtimes.php?action=reseed_dates', {
                method: 'POST',
                body: {}
            });
            btnReseedDemoDates.disabled = false;
            showGlobalAlert(res.message, res.success ? 'success' : 'error');
            if (res.success) {
                await loadAdminShowtimes();
                await loadDashboardStats();
            }
        });
    }

    /* ========================================================================
     * 5. QUẢN LÝ BẢNG GIÁ VÉ (api/admin/prices.php)
     * ======================================================================== */
    async function loadAdminPrices() {
        const res = await CineGoAPI.request('admin/prices.php?action=list');
        if (!res.success) return;

        const rules = res.data.price_rules || [];
        const tbody = document.getElementById('adminPricesTableBody');

        tbody.innerHTML = rules.map((r) => `
            <tr>
                <td>#${Number(r.id)}</td>
                <td><strong style="text-transform: uppercase;">${e(r.seat_type)}</strong></td>
                <td><span class="screen-badge">${e(r.time_slot)}</span></td>
                <td>${e(r.description)}</td>
                <td style="max-width: 180px;">
                    <input
                        type="number"
                        class="form-control price-rule-input"
                        data-rule-id="${Number(r.id)}"
                        value="${Number(r.price)}"
                        step="1000"
                        min="10000"
                    >
                </td>
            </tr>
        `).join('');
    }

    const btnSaveAllPrices = document.getElementById('btnSaveAllPrices');
    btnSaveAllPrices.addEventListener('click', async () => {
        if (btnSaveAllPrices.disabled) return;
        btnSaveAllPrices.disabled = true;
        btnSaveAllPrices.classList.add('is-loading');

        const inputs = document.querySelectorAll('.price-rule-input');
        const rules = Array.from(inputs).map((input) => ({
            id: Number(input.getAttribute('data-rule-id')),
            price: Number(input.value)
        }));

        const res = await CineGoAPI.request('admin/prices.php?action=update', {
            method: 'POST',
            body: { rules }
        });

        btnSaveAllPrices.disabled = false;
        btnSaveAllPrices.classList.remove('is-loading');

        showGlobalAlert(res.message, res.success ? 'success' : 'error');
        if (res.success) {
            await loadAdminPrices();
        }
    });

    /* ========================================================================
     * 6. DANH SÁCH VÉ ĐÃ BÁN & BỘ LỌC (api/admin/stats.php?action=bookings)
     * ======================================================================== */
    async function loadAdminBookings() {
        const dateVal = document.getElementById('bookingFilterDate').value;
        const movieVal = document.getElementById('bookingFilterMovie').value;
        const statusVal = document.getElementById('bookingFilterStatus').value;

        const params = new URLSearchParams({
            action: 'bookings',
            date: dateVal,
            movie_id: movieVal,
            status: statusVal
        });

        const res = await CineGoAPI.request(`admin/stats.php?${params.toString()}`);
        if (!res.success) return;

        const bookings = res.data.bookings || [];
        document.getElementById('filteredRevenueDisplay').textContent = formatCurrency(res.data.filtered_revenue);

        const tbody = document.getElementById('adminBookingsTableBody');
        if (bookings.length === 0) {
            tbody.innerHTML = '<tr><td colspan="7" style="text-align: center; color: var(--text-secondary);">Không có đơn vé nào khớp bộ lọc.</td></tr>';
            return;
        }

        tbody.innerHTML = bookings.map((b) => `
            <tr>
                <td>
                    <strong style="font-family: Consolas, monospace; color: var(--accent-gold);">
                        ${e(b.booking_code)}
                    </strong>
                    <div style="font-size: 0.75rem; color: var(--text-secondary);">Đặt: ${e(CineGoAPI.formatDateTimeVi(b.booked_at_vi))}</div>
                </td>
                <td>
                    <strong>${e(b.customer_name)}</strong>
                    <div style="font-size: 0.78rem; color: var(--text-secondary);">${e(b.customer_phone)}</div>
                </td>
                <td>
                    <strong>${e(b.movie_title)}</strong>
                    <div style="font-size: 0.78rem; color: var(--text-secondary);">${e(b.room_name)}</div>
                </td>
                <td>${e(CineGoAPI.formatDateTimeVi(b.show_time_vi))}</td>
                <td><strong style="color: #34d399;">${e(b.seat_snapshot)}</strong></td>
                <td><strong style="color: var(--accent-gold);">${formatCurrency(b.total_amount)}</strong></td>
                <td>
                    ${b.status === 'paid'
                        ? '<span class="ticket-status-pill paid">Đã thanh toán</span>'
                        : '<span class="ticket-status-pill cancelled">Đã hủy</span>'}
                </td>
            </tr>
        `).join('');
    }

    document.getElementById('btnApplyBookingFilter').addEventListener('click', loadAdminBookings);
    document.getElementById('btnResetBookingFilter').addEventListener('click', () => {
        document.getElementById('bookingFilterDate').value = '';
        document.getElementById('bookingFilterMovie').value = '';
        document.getElementById('bookingFilterStatus').value = 'all';
        loadAdminBookings();
    });

    /* ========================================================================
     * 7. QUẢN LÝ NGƯỜI DÙNG (api/admin/users.php)
     * ======================================================================== */
    async function loadAdminUsers(page = 1) {
        currentUsersPage = Math.max(1, Number(page) || 1);
        const keyword = (document.getElementById('userFilterKeyword')?.value || '').trim();
        const roleVal = document.getElementById('userFilterRole')?.value || 'all';
        const statusVal = document.getElementById('userFilterStatus')?.value || 'all';

        const params = new URLSearchParams({
            action: 'list',
            q: keyword,
            role: roleVal,
            status: statusVal,
            page: String(currentUsersPage),
            per_page: '10'
        });

        const res = await CineGoAPI.request(`admin/users.php?${params.toString()}`);
        if (!res.success) {
            showGlobalAlert(res.message || 'Không thể tải danh sách người dùng.', 'error');
            return;
        }

        const usersList = res.data.users || [];
        const activeAdminsCount = Number(res.data.active_admins_count || 1);
        const pg = res.data.pagination || { page: 1, total_pages: 1, total_items: usersList.length };

        const summaryBadge = document.getElementById('usersSummaryBadge');
        if (summaryBadge) {
            summaryBadge.textContent = `${Number(pg.total_items)} tài khoản • ${activeAdminsCount} Admin hoạt động`;
        }

        const tbody = document.getElementById('adminUsersTableBody');
        if (!tbody) return;

        if (usersList.length === 0) {
            tbody.innerHTML = '<tr><td colspan="8" style="text-align: center; color: var(--text-secondary);">Không tìm thấy người dùng nào khớp bộ lọc.</td></tr>';
        } else {
            tbody.innerHTML = usersList.map((u) => {
                const uid = Number(u.id);
                const isSelf = uid === Number(user.id);
                const isAdminRole = u.role === 'admin';
                const isActive = Number(u.is_active) === 1;
                const isLastActiveAdmin = isAdminRole && isActive && activeAdminsCount <= 1;

                const selfTag = isSelf ? ' <span class="screen-badge">Bạn</span>' : '';
                const roleBadgeHtml = isAdminRole
                    ? '<span class="role-badge admin">★ Quản trị</span>'
                    : '<span class="role-badge">Thành viên</span>';

                // Huy hiệu trạng thái có cả ký hiệu + chữ, không chỉ dựa vào màu
                const statusBadgeHtml = isActive
                    ? '<span class="ticket-status-pill paid">✓ Hoạt động</span>'
                    : '<span class="ticket-status-pill cancelled">✕ Đã khóa</span>';

                const disableLockBtn = (isSelf && isActive) || isLastActiveAdmin;
                const lockBtnReason = isSelf
                    ? 'Không thể tự khóa tài khoản của chính mình'
                    : (isLastActiveAdmin ? 'Hệ thống phải còn ít nhất 1 Quản trị viên hoạt động' : '');

                const disableDemoteBtn = (isSelf && isAdminRole) || isLastActiveAdmin;
                const roleBtnReason = isSelf
                    ? 'Không thể tự hạ quyền của chính mình'
                    : (isLastActiveAdmin ? 'Hệ thống phải còn ít nhất 1 Quản trị viên hoạt động' : '');

                const toggleActiveLabel = isActive ? 'Khóa' : 'Mở khóa';
                const toggleActiveClass = isActive ? 'btn-danger' : 'btn-outline';
                const nextRole = isAdminRole ? 'member' : 'admin';
                const toggleRoleLabel = isAdminRole ? 'Hạ về TV' : 'Cấp Admin';

                return `
                    <tr>
                        <td>#${uid}</td>
                        <td>
                            <strong>${e(u.full_name)}</strong>${selfTag}
                            <div style="font-size: var(--fs-xs); color: var(--text-secondary);">${e(u.email)}</div>
                        </td>
                        <td>${e(u.phone)}</td>
                        <td>${roleBadgeHtml}</td>
                        <td><strong>${Number(u.bookings_count)}</strong> vé</td>
                        <td style="font-size: var(--fs-xs); color: var(--text-secondary);">${e(CineGoAPI.formatDateTimeVi(u.created_at))}</td>
                        <td>${statusBadgeHtml}</td>
                        <td>
                            <div style="display: flex; gap: 6px; flex-wrap: wrap;">
                                <button
                                    type="button"
                                    class="btn ${toggleActiveClass} btn-sm btn-toggle-user-active"
                                    data-id="${uid}"
                                    data-name="${e(u.full_name)}"
                                    data-email="${e(u.email)}"
                                    data-next-active="${isActive ? '0' : '1'}"
                                    ${disableLockBtn ? `disabled title="${e(lockBtnReason)}"` : ''}
                                >
                                    ${toggleActiveLabel}
                                </button>
                                <button
                                    type="button"
                                    class="btn btn-outline btn-sm btn-toggle-user-role"
                                    data-id="${uid}"
                                    data-name="${e(u.full_name)}"
                                    data-email="${e(u.email)}"
                                    data-next-role="${nextRole}"
                                    ${disableDemoteBtn ? `disabled title="${e(roleBtnReason)}"` : ''}
                                >
                                    ${toggleRoleLabel}
                                </button>
                            </div>
                        </td>
                    </tr>
                `;
            }).join('');

            tbody.querySelectorAll('.btn-toggle-user-active').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    if (btn.disabled) return;
                    const uid = Number(btn.getAttribute('data-id'));
                    const uname = btn.getAttribute('data-name') || '';
                    const uemail = btn.getAttribute('data-email') || '';
                    const nextActive = Number(btn.getAttribute('data-next-active'));
                    const verb = nextActive === 0 ? 'KHÓA' : 'MỞ KHÓA';

                    const ok = window.confirm(
                        `Bạn có chắc chắn muốn ${verb} tài khoản "${uname}" (${uemail}) không?`
                    );
                    if (!ok) return;

                    btn.disabled = true;
                    const r = await CineGoAPI.request('admin/users.php?action=set_active', {
                        method: 'POST',
                        body: { user_id: uid, is_active: nextActive }
                    });
                    btn.disabled = false;

                    showGlobalAlert(r.message, r.success ? 'success' : 'error');
                    if (r.success) {
                        await loadAdminUsers(currentUsersPage);
                        await loadDashboardStats();
                    }
                });
            });

            tbody.querySelectorAll('.btn-toggle-user-role').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    if (btn.disabled) return;
                    const uid = Number(btn.getAttribute('data-id'));
                    const uname = btn.getAttribute('data-name') || '';
                    const uemail = btn.getAttribute('data-email') || '';
                    const nextRole = btn.getAttribute('data-next-role');
                    const roleText = nextRole === 'admin' ? 'Quản trị viên (Admin)' : 'Thành viên (Member)';

                    const ok = window.confirm(
                        `Bạn có chắc chắn muốn đổi vai trò của "${uname}" (${uemail}) thành ${roleText} không?`
                    );
                    if (!ok) return;

                    btn.disabled = true;
                    const r = await CineGoAPI.request('admin/users.php?action=set_role', {
                        method: 'POST',
                        body: { user_id: uid, role: nextRole }
                    });
                    btn.disabled = false;

                    showGlobalAlert(r.message, r.success ? 'success' : 'error');
                    if (r.success) {
                        await loadAdminUsers(currentUsersPage);
                    }
                });
            });
        }

        const pgBar = document.getElementById('adminUsersPagination');
        if (pgBar) {
            const totalPages = Math.max(1, Number(pg.total_pages) || 1);
            const curPage = Math.min(totalPages, Math.max(1, Number(pg.page) || 1));
            if (totalPages <= 1) {
                pgBar.innerHTML = `<span class="admin-pg-info">Hiển thị ${usersList.length} / ${Number(pg.total_items)} người dùng</span>`;
            } else {
                pgBar.innerHTML = `
                    <span class="admin-pg-info">Trang ${curPage} / ${totalPages} (${Number(pg.total_items)} người dùng)</span>
                    <div class="admin-pg-btns">
                        <button type="button" class="btn btn-outline btn-sm" id="btnUsersPrevPage" ${curPage <= 1 ? 'disabled' : ''}>← Trước</button>
                        <button type="button" class="btn btn-outline btn-sm" id="btnUsersNextPage" ${curPage >= totalPages ? 'disabled' : ''}>Sau →</button>
                    </div>
                `;
                document.getElementById('btnUsersPrevPage')?.addEventListener('click', () => {
                    if (curPage > 1) loadAdminUsers(curPage - 1);
                });
                document.getElementById('btnUsersNextPage')?.addEventListener('click', () => {
                    if (curPage < totalPages) loadAdminUsers(curPage + 1);
                });
            }
        }
    }

    const adminUserFilterForm = document.getElementById('adminUserFilterForm');
    if (adminUserFilterForm) {
        adminUserFilterForm.addEventListener('submit', (ev) => {
            ev.preventDefault();
            loadAdminUsers(1);
        });
        document.getElementById('userFilterRole')?.addEventListener('change', () => loadAdminUsers(1));
        document.getElementById('userFilterStatus')?.addEventListener('change', () => loadAdminUsers(1));
        document.getElementById('btnResetUserFilter')?.addEventListener('click', () => {
            document.getElementById('userFilterKeyword').value = '';
            document.getElementById('userFilterRole').value = 'all';
            document.getElementById('userFilterStatus').value = 'all';
            loadAdminUsers(1);
        });
    }
});

