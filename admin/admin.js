// admin/admin.js

document.addEventListener('DOMContentLoaded', async () => {
    const e = CineGoAPI.escapeHtml;
    const alertBox = document.getElementById('adminGlobalAlert');
    const publicRoot = window.CINEGO_PUBLIC_ROOT || '../public/';

    // Biến lưu đệm danh sách phim, phòng chiếu và trang người dùng hiện tại
    let cachedMovies = [];
    let cachedRooms = [];
    let cachedAdminShowtimes = [];
    let adminShowtimePage = 1;
    let adminShowtimeFiltersBound = false;
    const ADMIN_SHOWTIMES_PER_PAGE = 12;
    let currentUsersPage = 1;
    let lastHighlightedUserId = 0;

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
    const user = await CineGoAPI.syncSession();
    if (!user || user.role !== 'admin') {
        window.location.href = publicRoot + 'login.html?return_url=' + encodeURIComponent('../admin/index.html') + '&admin_required=1';
        return;
    }

    // Thiết lập ngày mặc định theo giờ địa phương (tránh lệch múi giờ UTC từ 00:00 - 06:59 giờ VN)
    const nowLocal = new Date();
    const todayStr = `${nowLocal.getFullYear()}-${String(nowLocal.getMonth() + 1).padStart(2, '0')}-${String(nowLocal.getDate()).padStart(2, '0')}`;
    document.getElementById('movieReleaseDate').value = todayStr;
    document.getElementById('showtimeStartTime').value = `${todayStr}T19:30`;
    await Promise.all([
        loadDashboardStats(),
        loadAdminMovies(),
        loadAdminRooms(),
        loadAdminShowtimes(),
        loadAdminPrices(),
        loadAdminBookings(),
        loadAdminUsers(1),
        loadAdminContacts()
    ]);

    function formatCurrency(amount) {
        return Number(amount || 0).toLocaleString('vi-VN') + '\u00A0đ';
    }

    function getMovieStatusLabel(status) {
        if (status === 'now_showing') return 'Đang chiếu';
        if (status === 'coming_soon') return 'Sắp chiếu';
        if (status === 'ended') return 'Ngừng chiếu';
        return String(status || '');
    }

    function getSeatTypeLabel(type) {
        if (type === 'vip') return 'Ghế VIP';
        if (type === 'couple') return 'Ghế đôi';
        return 'Ghế thường';
    }

    function getTimeSlotViLabel(slot) {
        const map = {
            morning: 'Suất sáng',
            afternoon: 'Suất chiều',
            evening: 'Suất tối',
            weekend: 'Cuối tuần',
            'Suất Sáng': 'Suất sáng',
            'Suất Chiều': 'Suất chiều',
            'Suất Tối': 'Suất tối',
            'Cuối Tuần': 'Cuối tuần',
            'Tiêu Chuẩn': 'Tiêu chuẩn'
        };
        return map[slot] || String(slot || '');
    }

    function normalizeRuleDesc(desc) {
        return String(desc || '')
            .replace(/Ghế Thường/g, 'Ghế thường')
            .replace(/Ghế Đôi/g, 'Ghế đôi')
            .replace(/Suất Sáng/g, 'Suất sáng')
            .replace(/Suất Chiều/g, 'Suất chiều')
            .replace(/Suất Tối/g, 'Suất tối')
            .replace(/Cuối Tuần/g, 'Cuối tuần')
            .replace(/Chủ Nhật/g, 'Chủ nhật');
    }

    function showGlobalAlert(message, type = 'success') {
        alertBox.textContent = message;
        alertBox.className = `alert-box show ${type === 'success' ? 'alert-success' : 'alert-error'}`;
        window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    function resolvePosterSrc(posterUrl) {
        return CineGoAPI.resolvePosterUrl(posterUrl, publicRoot);
    }

    function renderTableStateRow(colSpan, text, isError = false) {
        const color = isError ? 'var(--danger-text)' : 'var(--text-secondary)';
        return `<tr><td colspan="${colSpan}" style="text-align: center; padding: 20px 12px; color: ${color};">${e(text)}</td></tr>`;
    }

    /* ========================================================================
     * 1. DASHBOARD KPI & BIỂU ĐỒ DOANH THU BẰNG CSS (api/admin/stats.php)
     * ======================================================================== */
    async function loadDashboardStats() {
        const chartDateEl = document.getElementById('chartRevenueByDate');
        const chartMovieEl = document.getElementById('chartRevenueByMovie');
        if (chartDateEl && !chartDateEl.innerHTML.trim()) {
            chartDateEl.innerHTML = '<div style="color: var(--text-secondary);">Đang tải dữ liệu doanh thu theo ngày...</div>';
        }
        if (chartMovieEl && !chartMovieEl.innerHTML.trim()) {
            chartMovieEl.innerHTML = '<div style="color: var(--text-secondary);">Đang tải dữ liệu doanh thu theo phim...</div>';
        }

        const res = await CineGoAPI.request('admin/stats.php?action=overview');
        if (!res.success) {
            const errMsg = res.message || 'Không thể tải dữ liệu thống kê doanh thu.';
            if (chartDateEl) chartDateEl.innerHTML = `<div style="color: var(--danger-text);">${e(errMsg)}</div>`;
            if (chartMovieEl) chartMovieEl.innerHTML = `<div style="color: var(--danger-text);">${e(errMsg)}</div>`;
            return;
        }

        const kpi = res.data.kpi || {};
        const byDate = res.data.revenue_by_date || [];
        const byMovie = res.data.revenue_by_movie || [];

        document.getElementById('kpiTotalRevenue').textContent = formatCurrency(kpi.total_revenue);
        document.getElementById('kpiPaidOrders').textContent =
            `${Number(kpi.paid_bookings_count)} / ${Number(kpi.cancelled_bookings_count)}`;
        document.getElementById('kpiSeatsSold').textContent = `${Number(kpi.total_seats_sold)}\u00A0ghế`;
        document.getElementById('kpiMoviesMembers').textContent =
            `${Number(kpi.active_movies_count)} / ${Number(kpi.total_members_count)}`;

        // Vẽ Biểu đồ 1: Doanh thu theo Ngày chiếu bằng CSS Bar
        if (byDate.length === 0) {
            chartDateEl.innerHTML = '<div style="color: var(--text-secondary);">Chưa có dữ liệu doanh thu theo ngày.</div>';
        } else {
            const maxDateRev = Math.max(...byDate.map((d) => d.revenue), 1);
            chartDateEl.innerHTML = byDate.map((item) => {
                const percent = Math.max(6, Math.round((item.revenue / maxDateRev) * 100));
                return `
                    <div class="css-bar-item">
                        <div class="css-bar-header">
                            <span><strong>${e(CineGoAPI.formatDateVi(item.date_label))}</strong> (${Number(item.orders_count)}\u00A0đơn đặt vé)</span>
                            <strong style="color: var(--accent);">${formatCurrency(item.revenue)}</strong>
                        </div>
                        <div class="css-bar-track">
                            <div class="css-bar-fill" style="width: ${percent}%;"></div>
                        </div>
                    </div>
                `;
            }).join('');
        }

        // Vẽ Biểu đồ 2: Doanh thu theo Bộ phim bằng CSS Bar (mặc định Top 6, có nút mở rộng)
        if (byMovie.length === 0) {
            chartMovieEl.innerHTML = '<div style="color: var(--text-secondary);">Chưa có dữ liệu doanh thu theo bộ phim.</div>';
        } else {
            const sortedMovies = [...byMovie].sort((a, b) => Number(b.revenue || 0) - Number(a.revenue || 0));
            const maxMovieRev = Math.max(...sortedMovies.map((m) => Number(m.revenue || 0)), 1);
            const TOP_MOVIE_LIMIT = 6;
            let showAllMoviesRev = false;

            const renderMovieRevChart = () => {
                const visible = showAllMoviesRev ? sortedMovies : sortedMovies.slice(0, TOP_MOVIE_LIMIT);
                let chartHtml = visible.map((m) => {
                    const rev = Number(m.revenue || 0);
                    const percent = rev > 0 ? Math.max(6, Math.round((rev / maxMovieRev) * 100)) : 2;
                    return `
                        <div class="css-bar-item">
                            <div class="css-bar-header">
                                <span><strong>${e(m.movie_title)}</strong> (${Number(m.seats_sold)}\u00A0ghế)</span>
                                <strong style="color: var(--success);">${formatCurrency(rev)}</strong>
                            </div>
                            <div class="css-bar-track">
                                <div class="css-bar-fill green" style="width: ${percent}%;"></div>
                            </div>
                        </div>
                    `;
                }).join('');

                if (sortedMovies.length > TOP_MOVIE_LIMIT) {
                    chartHtml += `
                        <div class="admin-chart-toggle-wrap">
                            <button type="button" class="btn btn-outline btn-sm" id="btnToggleMovieRevChart">
                                ${showAllMoviesRev ? 'Thu gọn' : `Xem tất cả (${sortedMovies.length} phim)`}
                            </button>
                        </div>
                    `;
                }

                chartMovieEl.innerHTML = chartHtml;
                const toggleBtn = document.getElementById('btnToggleMovieRevChart');
                if (toggleBtn) {
                    toggleBtn.addEventListener('click', () => {
                        showAllMoviesRev = !showAllMoviesRev;
                        renderMovieRevChart();
                    });
                }
            };

            renderMovieRevChart();
        }
    }

    /* ========================================================================
     * 2. QUẢN LÝ PHIM & UPLOAD POSTER (api/admin/movies.php)
     * ======================================================================== */
    async function loadAdminMovies() {
        const tbody = document.getElementById('adminMoviesTableBody');
        if (tbody && !tbody.innerHTML.trim()) {
            tbody.innerHTML = renderTableStateRow(7, 'Đang tải danh sách phim...');
        }

        const res = await CineGoAPI.request('admin/movies.php?action=list');
        if (!res.success) {
            if (tbody) tbody.innerHTML = renderTableStateRow(7, res.message || 'Không thể tải danh sách phim.', true);
            return;
        }

        cachedMovies = res.data.movies || [];
        if (cachedMovies.length === 0) {
            tbody.innerHTML = renderTableStateRow(7, 'Hiện chưa có bộ phim nào trong hệ thống.');
            populateMovieSelects();
            return;
        }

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
                    <div style="font-size: var(--fs-xs); color: var(--text-secondary);">
                        ${e(m.genre)} • Độ tuổi: <strong>${e(m.age_rating)}</strong>
                    </div>
                </td>
                <td>${Number(m.duration_minutes)}\u00A0phút</td>
                <td><span class="status-ribbon ${e(m.status)}" style="position: static;">${e(getMovieStatusLabel(m.status))}</span></td>
                <td>${Number(m.total_showtimes)}\u00A0suất</td>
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
                document.getElementById('movieFormTitle').textContent = `Sửa phim #${movie.id}`;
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
                const posterFileInput = document.getElementById('moviePosterFile');
                if (posterFileInput) posterFileInput.value = '';
                const trailerInput = document.getElementById('movieTrailerUrl');
                if (trailerInput) trailerInput.value = movie.trailer_url || '';
                document.getElementById('movieDescription').value = movie.description;
            });
        });

        tbody.querySelectorAll('.btn-del-movie').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const id = Number(btn.getAttribute('data-id'));
                const movie = cachedMovies.find((x) => x.id === id);
                const mTitle = movie ? movie.title : `Phim #${id}`;
                const stCount = movie ? Number(movie.total_showtimes || 0) : 0;

                const ok = await CineGoAPI.confirmModal({
                    title: 'Xác nhận xóa bộ phim?',
                    descriptionHtml: `
                        <p class="cg-confirm-text">
                            Bạn sắp xóa bộ phim <strong>${e(mTitle)}</strong> (Mã #${id}${stCount > 0 ? ` • ${stCount}\u00A0suất chiếu` : ''}).
                        </p>
                        <p class="cg-confirm-subtext">
                            Nếu phim đã phát sinh vé bán, hệ thống sẽ chuyển phim sang trạng thái "Ngừng chiếu" và đóng các suất sắp tới chưa bán vé để bảo toàn lịch sử đơn.
                        </p>
                    `,
                    confirmLabel: 'Xác nhận xóa phim',
                    cancelLabel: 'Hủy',
                    variant: 'danger',
                    triggerEl: btn
                });
                if (!ok) return;

                const delRes = await CineGoAPI.request('admin/movies.php?action=delete', {
                    method: 'POST',
                    body: { id }
                });
                showGlobalAlert(delRes.message, delRes.success ? 'success' : 'error');
                await loadAdminMovies();
                await loadAdminShowtimes();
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
        document.getElementById('movieFormTitle').textContent = '+ Thêm phim mới';
        document.getElementById('movieReleaseDate').value = todayStr;
    }

    document.getElementById('btnResetMovieForm').addEventListener('click', resetMovieForm);

    /* ========================================================================
     * 3. QUẢN LÝ PHÒNG CHIẾU (api/admin/rooms.php)
     * ======================================================================== */
    async function loadAdminRooms() {
        const tbody = document.getElementById('adminRoomsTableBody');
        if (tbody && !tbody.innerHTML.trim()) {
            tbody.innerHTML = renderTableStateRow(7, 'Đang tải danh sách phòng chiếu...');
        }

        const res = await CineGoAPI.request('admin/rooms.php?action=list');
        if (!res.success) {
            if (tbody) tbody.innerHTML = renderTableStateRow(7, res.message || 'Không thể tải danh sách phòng chiếu.', true);
            return;
        }

        cachedRooms = res.data.rooms || [];
        const showtimeRoomSelect = document.getElementById('showtimeRoomId');
        if (cachedRooms.length === 0) {
            tbody.innerHTML = renderTableStateRow(7, 'Hiện chưa có phòng chiếu nào trong hệ thống.');
            if (showtimeRoomSelect) showtimeRoomSelect.innerHTML = '';
            return;
        }

        tbody.innerHTML = cachedRooms.map((r) => `
            <tr>
                <td class="col-room-id">#${Number(r.id)}</td>
                <td class="col-room-name"><strong>${e(r.name)}</strong></td>
                <td class="col-room-screen"><span class="screen-badge">${e(r.screen_type)}</span></td>
                <td class="col-room-size">${Number(r.total_rows)}×${Number(r.total_cols)} <span>(${Number(r.total_seats)} ghế)</span></td>
                <td class="col-room-seats">
                    <span class="room-seat-breakdown">
                        <span>Thường: <strong>${Number(r.standard_seats)}</strong></span>
                        <span>|</span>
                        <span>VIP: <strong style="color: var(--accent);">${Number(r.vip_seats)}</strong></span>
                        <span>|</span>
                        <span>Đôi: <strong style="color: #be185d;">${Number(r.couple_seats)}</strong></span>
                    </span>
                </td>
                <td class="col-room-status">${r.status === 'active'
                ? '<span class="ticket-status-pill paid">Hoạt động</span>'
                : '<span class="ticket-status-pill cancelled">Bảo trì</span>'}</td>
                <td class="col-room-actions">
                    <div class="room-actions-wrap">
                        <button type="button" class="btn btn-outline btn-sm btn-edit-room" data-id="${Number(r.id)}">Sửa</button>
                        <button type="button" class="btn btn-danger btn-sm btn-del-room" data-id="${Number(r.id)}">Xóa</button>
                    </div>
                </td>
            </tr>
        `).join('');

        // Cập nhật <select> chọn phòng ở tab Suất chiếu (đánh dấu rõ phòng bảo trì)
        if (showtimeRoomSelect) {
            showtimeRoomSelect.innerHTML = cachedRooms
                .map((r) => {
                    const maintNote = r.status !== 'active' ? ' — Đang bảo trì' : '';
                    return `<option value="${Number(r.id)}">${e(r.name)} (${e(r.screen_type)})${maintNote}</option>`;
                })
                .join('');
        }

        tbody.querySelectorAll('.btn-edit-room').forEach((btn) => {
            btn.addEventListener('click', () => {
                const room = cachedRooms.find((x) => x.id === Number(btn.getAttribute('data-id')));
                if (!room) return;
                document.getElementById('roomFormTitle').textContent = `Sửa phòng #${room.id}`;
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
                const room = cachedRooms.find((x) => x.id === id);
                const rName = room ? room.name : `Phòng #${id}`;
                const rSeats = room ? Number(room.total_seats || 0) : 0;

                const ok = await CineGoAPI.confirmModal({
                    title: 'Xác nhận xóa phòng chiếu?',
                    descriptionHtml: `
                        <p class="cg-confirm-text">
                            Bạn sắp xóa phòng chiếu <strong>${e(rName)}</strong> (Mã #${id}${rSeats > 0 ? ` • ${rSeats}\u00A0ghế` : ''}).
                        </p>
                        <p class="cg-confirm-subtext">
                            Chỉ các phòng chưa từng có vé bán mới có thể xóa vĩnh viễn; phòng đã có lịch sử vé bán sẽ được máy chủ giữ lại an toàn.
                        </p>
                    `,
                    confirmLabel: 'Xóa phòng chiếu',
                    cancelLabel: 'Hủy',
                    variant: 'danger',
                    triggerEl: btn
                });
                if (!ok) return;

                const delRes = await CineGoAPI.request('admin/rooms.php?action=delete', {
                    method: 'POST',
                    body: { id }
                });
                showGlobalAlert(delRes.message, delRes.success ? 'success' : 'error');
                await loadAdminRooms();
                await loadAdminShowtimes();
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
            document.getElementById('roomFormTitle').textContent = '+ Thêm phòng chiếu mới';
            await loadAdminRooms();
        }
    });

    document.getElementById('btnResetRoomForm').addEventListener('click', () => {
        document.getElementById('adminRoomForm').reset();
        document.getElementById('roomId').value = '0';
        document.getElementById('roomFormTitle').textContent = '+ Thêm phòng chiếu mới';
    });

    /* ========================================================================
     * 4. QUẢN LÝ SUẤT CHIẾU - CHẶN TRÙNG GIỜ (api/admin/showtimes.php)
     * ======================================================================== */
    function normalizeViSearch(str) {
        return String(str || '')
            .normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '')
            .replace(/[đĐ]/g, 'd')
            .toLowerCase()
            .trim();
    }

    function renderAdminShowtimesTable() {
        const tbody = document.getElementById('adminShowtimesTableBody');
        const paginationEl = document.getElementById('adminShowtimesPagination');
        const dateSelect = document.getElementById('adminShowtimeFilterDate');
        const queryInput = document.getElementById('adminShowtimeFilterQuery');
        if (!tbody) return;

        const selectedDate = dateSelect ? dateSelect.value : 'all';
        const qNorm = queryInput ? normalizeViSearch(queryInput.value) : '';

        const filtered = cachedAdminShowtimes.filter((st) => {
            if (selectedDate && selectedDate !== 'all') {
                const stDate = String(st.start_time || '').slice(0, 10);
                if (stDate !== selectedDate) return false;
            }
            if (qNorm) {
                const hay = normalizeViSearch(`${st.movie_title || ''} ${st.room_name || ''}`);
                if (!hay.includes(qNorm)) return false;
            }
            return true;
        });

        const total = filtered.length;
        if (total === 0) {
            tbody.innerHTML = renderTableStateRow(8, cachedAdminShowtimes.length === 0
                ? 'Hiện chưa có suất chiếu nào được xếp lịch.'
                : 'Không có suất chiếu nào khớp với bộ lọc hiện tại.');
            if (paginationEl) paginationEl.innerHTML = '';
            return;
        }

        const totalPages = Math.max(1, Math.ceil(total / ADMIN_SHOWTIMES_PER_PAGE));
        if (adminShowtimePage > totalPages) adminShowtimePage = totalPages;
        if (adminShowtimePage < 1) adminShowtimePage = 1;

        const startIdx = (adminShowtimePage - 1) * ADMIN_SHOWTIMES_PER_PAGE;
        const pageItems = filtered.slice(startIdx, startIdx + ADMIN_SHOWTIMES_PER_PAGE);

        tbody.innerHTML = pageItems.map((st) => `
            <tr>
                <td>#${Number(st.id)}</td>
                <td><strong>${e(st.movie_title)}</strong></td>
                <td>${e(st.room_name)}</td>
                <td>
                    <strong style="color: var(--accent);">${e(CineGoAPI.formatDateTimeVi(st.start_time))}</strong>
                    <div style="font-size: var(--fs-xs); color: var(--text-secondary);">– ${e(String(st.end_time || '').slice(11, 16))}</div>
                </td>
                <td><span class="screen-badge">${e(getTimeSlotViLabel(st.time_slot || st.time_slot_label))}</span></td>
                <td><strong>${Number(st.sold_seats)}</strong>\u00A0ghế</td>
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

        if (paginationEl) {
            const fromNum = startIdx + 1;
            const toNum = startIdx + pageItems.length;
            let pagesHtml = '';
            const winStart = Math.max(1, adminShowtimePage - 2);
            const winEnd = Math.min(totalPages, winStart + 4);
            const adjStart = Math.max(1, winEnd - 4);
            for (let p = adjStart; p <= winEnd; p++) {
                pagesHtml += `
                    <button type="button" class="btn btn-sm pagination-page-btn ${p === adminShowtimePage ? 'btn-primary is-active' : 'btn-outline'}" data-st-page="${p}" aria-current="${p === adminShowtimePage ? 'page' : 'false'}">${p}</button>
                `;
            }

            paginationEl.innerHTML = `
                <span class="admin-pg-info">Hiển thị <strong>${fromNum}–${toNum}</strong> / <strong>${total}</strong> suất chiếu (Trang ${adminShowtimePage}/${totalPages})</span>
                ${totalPages > 1 ? `
                    <div class="pagination-pages">
                        <button type="button" class="btn btn-outline btn-sm pagination-btn" data-st-page="${adminShowtimePage - 1}" ${adminShowtimePage <= 1 ? 'disabled' : ''}>← Trang trước</button>
                        ${pagesHtml}
                        <button type="button" class="btn btn-outline btn-sm pagination-btn" data-st-page="${adminShowtimePage + 1}" ${adminShowtimePage >= totalPages ? 'disabled' : ''}>Trang sau →</button>
                    </div>
                ` : ''}
            `;

            paginationEl.querySelectorAll('button[data-st-page]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const nextP = Number(btn.getAttribute('data-st-page'));
                    if (!nextP || nextP === adminShowtimePage || nextP < 1 || nextP > totalPages) return;
                    adminShowtimePage = nextP;
                    renderAdminShowtimesTable();
                });
            });
        }

        tbody.querySelectorAll('.btn-edit-showtime').forEach((btn) => {
            btn.addEventListener('click', () => {
                const st = cachedAdminShowtimes.find((x) => x.id === Number(btn.getAttribute('data-id')));
                if (!st) return;
                document.getElementById('showtimeFormTitle').textContent = `Sửa suất chiếu #${st.id}`;
                document.getElementById('showtimeId').value = st.id;
                const movieSel = document.getElementById('showtimeMovieId');
                if (movieSel) {
                    movieSel.querySelectorAll('option[data-temp-ended="1"]').forEach((opt) => opt.remove());
                    if (!Array.from(movieSel.options).some((opt) => Number(opt.value) === Number(st.movie_id))) {
                        const tmpOpt = document.createElement('option');
                        tmpOpt.value = String(st.movie_id);
                        tmpOpt.textContent = `${st.movie_title} (Đã ngừng chiếu)`;
                        tmpOpt.setAttribute('data-temp-ended', '1');
                        movieSel.appendChild(tmpOpt);
                    }
                    movieSel.value = String(st.movie_id);
                }
                document.getElementById('showtimeRoomId').value = String(st.room_id);
                document.getElementById('showtimeStartTime').value = String(st.start_time).replace(' ', 'T').slice(0, 16);
                document.getElementById('showtimeBasePrice').value = st.base_price;
                document.getElementById('showtimeStatus').value = st.status;
                window.scrollTo({ top: 0, behavior: 'smooth' });
            });
        });

        tbody.querySelectorAll('.btn-del-showtime').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const id = Number(btn.getAttribute('data-id'));
                const st = cachedAdminShowtimes.find((x) => x.id === id);
                const stDesc = st
                    ? `phim <strong>${e(st.movie_title)}</strong> tại <strong>${e(st.room_name)}</strong> (${e(CineGoAPI.formatDateTimeVi(st.start_time))})`
                    : `suất chiếu #${id}`;

                const ok = await CineGoAPI.confirmModal({
                    title: 'Xóa hoặc hủy suất chiếu?',
                    descriptionHtml: `
                        <p class="cg-confirm-text">
                            Bạn sắp xóa hoặc hủy ${stDesc} (Mã #${id}).
                        </p>
                        <p class="cg-confirm-subtext">
                            Nếu suất chiếu đã có đơn đặt vé, hệ thống sẽ chuyển trạng thái sang "Đã hủy" thay vì xóa bản ghi.
                        </p>
                    `,
                    confirmLabel: 'Xác nhận xóa / hủy',
                    cancelLabel: 'Hủy',
                    variant: 'danger',
                    triggerEl: btn
                });
                if (!ok) return;

                const delRes = await CineGoAPI.request('admin/showtimes.php?action=delete', {
                    method: 'POST',
                    body: { id }
                });
                showGlobalAlert(delRes.message, delRes.success ? 'success' : 'error');
                await loadAdminShowtimes();
                await loadAdminMovies();
            });
        });
    }

    async function loadAdminShowtimes() {
        const tbody = document.getElementById('adminShowtimesTableBody');
        const paginationEl = document.getElementById('adminShowtimesPagination');
        if (tbody && !tbody.innerHTML.trim()) {
            tbody.innerHTML = renderTableStateRow(8, 'Đang tải lịch suất chiếu...');
        }

        const res = await CineGoAPI.request('admin/showtimes.php?action=list');
        if (!res.success) {
            if (tbody) tbody.innerHTML = renderTableStateRow(8, res.message || 'Không thể tải danh sách suất chiếu.', true);
            if (paginationEl) paginationEl.innerHTML = '';
            return;
        }

        cachedAdminShowtimes = res.data.showtimes || [];

        const dateSelect = document.getElementById('adminShowtimeFilterDate');
        const queryInput = document.getElementById('adminShowtimeFilterQuery');
        const resetBtn = document.getElementById('btnResetShowtimeFilter');
        if (dateSelect) {
            const prevDate = dateSelect.value || 'all';
            const uniqueDates = Array.from(new Set(
                cachedAdminShowtimes.map((st) => String(st.start_time || '').slice(0, 10)).filter(Boolean)
            )).sort();
            dateSelect.innerHTML = '<option value="all">Tất cả ngày chiếu</option>' + uniqueDates
                .map((d) => `<option value="${e(d)}">${e(CineGoAPI.formatDateVi(d))}</option>`)
                .join('');
            dateSelect.value = uniqueDates.includes(prevDate) ? prevDate : 'all';
        }

        if (!adminShowtimeFiltersBound) {
            adminShowtimeFiltersBound = true;
            if (dateSelect) {
                dateSelect.addEventListener('change', () => {
                    adminShowtimePage = 1;
                    renderAdminShowtimesTable();
                });
            }
            if (queryInput) {
                queryInput.addEventListener('input', () => {
                    adminShowtimePage = 1;
                    renderAdminShowtimesTable();
                });
            }
            if (resetBtn) {
                resetBtn.addEventListener('click', () => {
                    if (dateSelect) dateSelect.value = 'all';
                    if (queryInput) queryInput.value = '';
                    adminShowtimePage = 1;
                    renderAdminShowtimesTable();
                });
            }
        }

        renderAdminShowtimesTable();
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
            resetShowtimeForm();
            await loadAdminShowtimes();
            await loadAdminMovies();
        }
    });

    function resetShowtimeForm() {
        const form = document.getElementById('adminShowtimeForm');
        if (form) form.reset();
        const movieSel = document.getElementById('showtimeMovieId');
        if (movieSel) {
            movieSel.querySelectorAll('option[data-temp-ended="1"]').forEach((opt) => opt.remove());
        }
        document.getElementById('showtimeId').value = '0';
        document.getElementById('showtimeFormTitle').textContent = '+ Xếp suất chiếu mới';
        document.getElementById('showtimeStartTime').value = `${todayStr}T19:30`;
        document.getElementById('showtimeBasePrice').value = '65000';
        document.getElementById('showtimeStatus').value = 'scheduled';
    }

    document.getElementById('btnResetShowtimeForm').addEventListener('click', resetShowtimeForm);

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
                await loadAdminMovies();
                await loadDashboardStats();
            }
        });
    }

    /* ========================================================================
     * 5. QUẢN LÝ BẢNG GIÁ VÉ (api/admin/prices.php)
     * ======================================================================== */
    async function loadAdminPrices() {
        const tbody = document.getElementById('adminPricesTableBody');
        if (tbody && !tbody.innerHTML.trim()) {
            tbody.innerHTML = renderTableStateRow(5, 'Đang tải bảng cấu hình giá vé...');
        }

        const res = await CineGoAPI.request('admin/prices.php?action=list');
        if (!res.success) {
            if (tbody) tbody.innerHTML = renderTableStateRow(5, res.message || 'Không thể tải bảng cấu hình giá vé.', true);
            return;
        }

        const rules = res.data.price_rules || [];
        if (rules.length === 0) {
            tbody.innerHTML = renderTableStateRow(5, 'Chưa có quy tắc giá vé nào trong cơ sở dữ liệu.');
            return;
        }

        tbody.innerHTML = rules.map((r) => `
            <tr>
                <td>#${Number(r.id)}</td>
                <td><strong>${e(getSeatTypeLabel(r.seat_type))}</strong></td>
                <td><span class="screen-badge">${e(getTimeSlotViLabel(r.time_slot))}</span></td>
                <td>${e(normalizeRuleDesc(r.description))}</td>
                <td style="max-width: 180px;">
                    <input
                        type="number"
                        class="form-control price-rule-input"
                        data-rule-id="${Number(r.id)}"
                        value="${Number(r.price)}"
                        step="1000"
                        min="10000"
                        aria-label="Đơn giá ${e(getSeatTypeLabel(r.seat_type))} ${e(getTimeSlotViLabel(r.time_slot))}"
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
        const tbody = document.getElementById('adminBookingsTableBody');
        if (tbody && !tbody.innerHTML.trim()) {
            tbody.innerHTML = renderTableStateRow(7, 'Đang tải danh sách đơn đặt vé...');
        }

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
        if (!res.success) {
            if (tbody) tbody.innerHTML = renderTableStateRow(7, res.message || 'Không thể tải danh sách đơn đặt vé.', true);
            return;
        }

        const bookings = res.data.bookings || [];
        document.getElementById('filteredRevenueDisplay').textContent = formatCurrency(res.data.filtered_revenue);

        if (bookings.length === 0) {
            tbody.innerHTML = renderTableStateRow(7, 'Không có đơn đặt vé nào khớp bộ lọc.');
            return;
        }

        tbody.innerHTML = bookings.map((b) => `
            <tr>
                <td>
                    <strong style="font-family: Consolas, monospace; color: var(--accent);">
                        ${e(b.booking_code)}
                    </strong>
                    <div style="font-size: var(--fs-xs); color: var(--text-secondary);">Đặt: ${e(CineGoAPI.formatDateTimeVi(b.booked_at_vi))}</div>
                </td>
                <td>
                    <strong>${e(b.customer_name)}</strong>
                    <div style="font-size: var(--fs-xs); color: var(--text-secondary);">${e(b.customer_phone)}</div>
                </td>
                <td>
                    <strong>${e(b.movie_title)}</strong>
                    <div style="font-size: var(--fs-xs); color: var(--text-secondary);">${e(b.room_name)}</div>
                </td>
                <td>${e(CineGoAPI.formatDateTimeVi(b.show_time_vi))}</td>
                <td><strong style="color: var(--success);">${e(b.seat_snapshot)}</strong></td>
                <td><strong style="color: var(--accent);">${formatCurrency(b.total_amount)}</strong></td>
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
        const tbody = document.getElementById('adminUsersTableBody');
        if (tbody && !tbody.innerHTML.trim()) {
            tbody.innerHTML = renderTableStateRow(8, 'Đang tải danh sách người dùng...');
        }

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
            if (tbody) tbody.innerHTML = renderTableStateRow(8, res.message || 'Không thể tải danh sách người dùng.', true);
            showGlobalAlert(res.message || 'Không thể tải danh sách người dùng.', 'error');
            return;
        }

        const usersList = res.data.users || [];
        const activeAdminsCount = Number(res.data.active_admins_count || 1);
        const pg = res.data.pagination || { page: 1, total_pages: 1, total_items: usersList.length };

        const summaryBadge = document.getElementById('usersSummaryBadge');
        if (summaryBadge) {
            summaryBadge.textContent = `${Number(pg.total_items)}\u00A0tài khoản • ${activeAdminsCount}\u00A0quản trị viên hoạt động`;
        }

        if (!tbody) return;

        if (usersList.length === 0) {
            tbody.innerHTML = renderTableStateRow(8, 'Không tìm thấy người dùng nào khớp bộ lọc.');
        } else {
            tbody.innerHTML = usersList.map((u) => {
                const uid = Number(u.id);
                const isSelf = uid === Number(user.id);
                const isAdminRole = u.role === 'admin';
                const isActive = Number(u.is_active) === 1;
                const isLastActiveAdmin = isAdminRole && isActive && activeAdminsCount <= 1;

                const selfTag = isSelf ? ' <span class="screen-badge">Bạn</span>' : '';
                const roleBadgeHtml = isAdminRole
                    ? '<span class="role-badge admin">Quản trị</span>'
                    : '<span class="role-badge">Thành viên</span>';

                // Huy hiệu trạng thái có cả ký hiệu + chữ, không chỉ dựa vào màu
                const statusBadgeHtml = isActive
                    ? '<span class="ticket-status-pill paid">✓ Hoạt động</span>'
                    : '<span class="ticket-status-pill cancelled">✕ Đã khóa</span>';

                const disableLockBtn = (isSelf && isActive) || isLastActiveAdmin;
                const lockBtnReason = isSelf
                    ? 'Đây là tài khoản của bạn'
                    : (isLastActiveAdmin ? 'Hệ thống phải còn ít nhất 1 Quản trị viên hoạt động' : '');

                const disableDemoteBtn = (isSelf && isAdminRole) || isLastActiveAdmin;
                const roleBtnReason = isSelf
                    ? 'Đây là tài khoản của bạn'
                    : (isLastActiveAdmin ? 'Hệ thống phải còn ít nhất 1 Quản trị viên hoạt động' : '');

                const inlineDisabledReason = (disableLockBtn || disableDemoteBtn)
                    ? (isSelf
                        ? 'Đây là tài khoản của bạn'
                        : 'Hệ thống phải còn ít nhất 1 Quản trị viên hoạt động')
                    : '';

                const toggleActiveLabel = isActive ? 'Khóa' : 'Mở khóa';
                const toggleActiveClass = isActive ? 'btn-danger' : 'btn-outline';
                const nextRole = isAdminRole ? 'member' : 'admin';
                const toggleRoleLabel = isAdminRole ? 'Hạ về thành viên' : 'Cấp quyền quản trị';
                const rowHighlightCls = uid === lastHighlightedUserId ? ' class="is-just-updated"' : '';

                return `
                    <tr data-user-id="${uid}"${rowHighlightCls}>
                        <td>#${uid}</td>
                        <td>
                            <strong>${e(u.full_name)}</strong>${selfTag}
                            <div style="font-size: var(--fs-xs); color: var(--text-secondary);">${e(u.email)}</div>
                        </td>
                        <td>${e(u.phone)}</td>
                        <td>${roleBadgeHtml}</td>
                        <td><strong>${Number(u.bookings_count)}</strong>\u00A0vé</td>
                        <td style="font-size: var(--fs-xs); color: var(--text-secondary);">${e(CineGoAPI.formatDateTimeVi(u.created_at))}</td>
                        <td>${statusBadgeHtml}</td>
                        <td>
                            <div class="user-action-cell">
                                <div class="user-action-btns">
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
                                ${inlineDisabledReason ? `<div class="user-action-disabled-note">${e(inlineDisabledReason)}</div>` : ''}
                            </div>
                        </td>
                    </tr>
                `;
            }).join('');

            if (lastHighlightedUserId > 0) {
                const highlightedId = lastHighlightedUserId;
                lastHighlightedUserId = 0;
                setTimeout(() => {
                    const rowEl = tbody.querySelector(`tr[data-user-id="${highlightedId}"]`);
                    if (rowEl) rowEl.classList.remove('is-just-updated');
                }, 2000);
            }

            tbody.querySelectorAll('.btn-toggle-user-active').forEach((btn) => {
                btn.addEventListener('click', async () => {
                    if (btn.disabled) return;
                    const uid = Number(btn.getAttribute('data-id'));
                    const uname = btn.getAttribute('data-name') || '';
                    const uemail = btn.getAttribute('data-email') || '';
                    const nextActive = Number(btn.getAttribute('data-next-active'));
                    const isLocking = nextActive === 0;

                    const ok = await CineGoAPI.confirmModal({
                        title: isLocking ? 'Khóa tài khoản người dùng?' : 'Mở khóa tài khoản người dùng?',
                        descriptionHtml: `
                            <p class="cg-confirm-text">
                                Bạn sắp <strong>${isLocking ? 'khóa tạm thời' : 'mở khóa hoạt động'}</strong> tài khoản của <strong>${e(uname)}</strong> (${e(uemail)}).
                            </p>
                            <p class="cg-confirm-subtext">
                                ${isLocking
                                ? 'Người dùng này sẽ không thể đăng nhập hoặc tiếp tục giữ ghế, đặt vé cho đến khi được mở khóa lại.'
                                : 'Sau khi mở khóa, người dùng có thể đăng nhập và đặt vé trở lại bình thường.'}
                            </p>
                        `,
                        confirmLabel: isLocking ? 'Khóa tài khoản' : 'Mở khóa tài khoản',
                        cancelLabel: 'Hủy',
                        variant: isLocking ? 'danger' : 'primary',
                        triggerEl: btn
                    });
                    if (!ok) return;

                    btn.disabled = true;
                    const r = await CineGoAPI.request('admin/users.php?action=set_active', {
                        method: 'POST',
                        body: { user_id: uid, is_active: nextActive }
                    });
                    btn.disabled = false;

                    showGlobalAlert(r.message, r.success ? 'success' : 'error');
                    if (r.success) {
                        lastHighlightedUserId = uid;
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
                    const isPromoting = nextRole === 'admin';
                    const roleText = isPromoting ? 'Quản trị viên' : 'Thành viên';

                    const ok = await CineGoAPI.confirmModal({
                        title: 'Xác nhận thay đổi vai trò tài khoản?',
                        descriptionHtml: `
                            <p class="cg-confirm-text">
                                Bạn sắp chuyển vai trò của <strong>${e(uname)}</strong> (${e(uemail)}) sang <strong>${roleText}</strong>.
                            </p>
                            <p class="cg-confirm-subtext">
                                ${isPromoting
                                ? 'Tài khoản này sẽ có toàn quyền truy cập Trung tâm quản trị (quản lý phim, phòng chiếu, suất chiếu, giá vé và người dùng).'
                                : 'Tài khoản này sẽ trở về quyền Thành viên thông thường và không còn truy cập được trang quản trị.'}
                            </p>
                        `,
                        confirmLabel: isPromoting ? 'Cấp quyền quản trị' : 'Hạ về thành viên',
                        cancelLabel: 'Hủy',
                        variant: 'danger',
                        triggerEl: btn
                    });
                    if (!ok) return;

                    btn.disabled = true;
                    const r = await CineGoAPI.request('admin/users.php?action=set_role', {
                        method: 'POST',
                        body: { user_id: uid, role: nextRole }
                    });
                    btn.disabled = false;

                    showGlobalAlert(r.message, r.success ? 'success' : 'error');
                    if (r.success) {
                        lastHighlightedUserId = uid;
                        await loadAdminUsers(currentUsersPage);
                        await loadDashboardStats();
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

    /* ========================================================================
     * 8. QUẢN LÝ GÓP Ý & LIÊN HỆ CỦA KHÁCH HÀNG (api/admin/contacts.php)
     * ======================================================================== */
    async function loadAdminContacts() {
        const tbody = document.getElementById('adminContactsTableBody');
        const summaryBadge = document.getElementById('contactsSummaryBadge');
        const tabBtn = document.getElementById('tabBtnAdminContacts');
        const statusFilter = document.getElementById('contactFilterStatus')?.value || 'all';

        if (!tbody) return;
        tbody.innerHTML = renderTableStateRow(7, 'Đang tải danh sách góp ý...');

        const res = await CineGoAPI.request(`admin/contacts.php?action=list&status=${encodeURIComponent(statusFilter)}`, { method: 'GET' });
        if (!res.success) {
            tbody.innerHTML = renderTableStateRow(7, res.message || 'Không tải được danh sách góp ý.', true);
            return;
        }

        const list = res.data.contacts || [];
        const newCount = Number(res.data.new_count || 0);
        const totalCount = Number(res.data.total_count || 0);

        if (summaryBadge) {
            summaryBadge.textContent = `${totalCount} góp ý • ${newCount} chưa xử lý`;
        }
        if (tabBtn) {
            tabBtn.textContent = newCount > 0 ? `8. Góp ý (${newCount})` : '8. Góp ý';
        }

        if (list.length === 0) {
            tbody.innerHTML = renderTableStateRow(7, 'Chưa có góp ý nào trong mục này.');
            return;
        }

        tbody.innerHTML = list.map((c) => {
            const isResolved = c.status === 'resolved';
            const statusHtml = isResolved
                ? '<span class="ticket-status-pill paid">Đã xử lý</span>'
                : '<span class="ticket-status-pill cancelled">Chưa xử lý</span>';
            const toggleLabel = isResolved ? 'Mở lại' : 'Đã xử lý';
            const memberHint = c.member_email ? `<div style="font-size:0.78rem;color:var(--text-secondary);">TV: ${e(c.member_email)}</div>` : '';

            return `
                <tr>
                    <td><strong>#${Number(c.id)}</strong></td>
                    <td><strong>${e(c.full_name)}</strong>${memberHint}</td>
                    <td>${e(c.contact_info)}</td>
                    <td style="max-width:340px;white-space:pre-wrap;word-break:break-word;">${e(c.message)}</td>
                    <td style="white-space:nowrap;">${e(c.created_at)}</td>
                    <td>${statusHtml}</td>
                    <td style="white-space:nowrap;">
                        <button type="button" class="btn btn-outline btn-sm btn-toggle-contact" data-id="${Number(c.id)}">${toggleLabel}</button>
                        <button type="button" class="btn btn-danger btn-sm btn-delete-contact" data-id="${Number(c.id)}">Xóa</button>
                    </td>
                </tr>
            `;
        }).join('');

        tbody.querySelectorAll('.btn-toggle-contact').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const id = Number(btn.dataset.id);
                btn.disabled = true;
                const r = await CineGoAPI.request('admin/contacts.php?action=toggle_status', {
                    method: 'POST',
                    body: { id }
                });
                showGlobalAlert(r.message, r.success ? 'success' : 'error');
                await loadAdminContacts();
            });
        });

        tbody.querySelectorAll('.btn-delete-contact').forEach((btn) => {
            btn.addEventListener('click', async () => {
                const id = Number(btn.dataset.id);
                const ok = await CineGoAPI.confirmModal({
                    title: `Xóa góp ý #${id}?`,
                    message: 'Góp ý này sẽ bị xóa vĩnh viễn khỏi hệ thống.',
                    confirmLabel: 'Xóa góp ý',
                    cancelLabel: 'Hủy',
                    variant: 'danger',
                    triggerEl: btn
                });
                if (!ok) return;

                btn.disabled = true;
                const r = await CineGoAPI.request('admin/contacts.php?action=delete', {
                    method: 'POST',
                    body: { id }
                });
                showGlobalAlert(r.message, r.success ? 'success' : 'error');
                await loadAdminContacts();
            });
        });
    }

    document.getElementById('contactFilterStatus')?.addEventListener('change', () => {
        loadAdminContacts();
    });
});

