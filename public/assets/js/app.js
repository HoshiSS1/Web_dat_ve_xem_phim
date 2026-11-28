/**
 * ============================================================================
 * TÊN FILE: public/assets/js/app.js
 * MỤC ĐÍCH: Điều khiển hiển thị và tương tác cho 3 trang giao diện Khách:
 *           1. Trang chủ (public/index.html)       -> data-page="home"
 *           2. Trang danh sách phim (movies.html) -> data-page="movies"
 *           3. Trang chi tiết phim (movie.html)   -> data-page="movie-detail"
 * ============================================================================
 */

document.addEventListener('DOMContentLoaded', async () => {
    const e = CineGoAPI.escapeHtml;

    await CineGoAPI.syncSession();

    const pageType = document.body.getAttribute('data-page') || 'home';

    if (pageType === 'home') {
        initHomePage();
    } else if (pageType === 'movies') {
        initMoviesListPage();
    } else if (pageType === 'movie-detail') {
        initMovieDetailPage();
    }

    function formatCurrency(amount) {
        return Number(amount || 0).toLocaleString('vi-VN') + ' đ';
    }

    const formatDateVi = CineGoAPI.formatDateVi;

    // Giải thích nhãn độ tuổi bằng lời thường cho phụ huynh
    function ageRatingHint(code) {
        const map = {
            P: 'P: phim phổ biến cho mọi lứa tuổi',
            K: 'K: dưới 13 tuổi cần xem cùng cha mẹ hoặc người giám hộ',
            T13: 'T13: dành cho khán giả từ đủ 13 tuổi',
            T16: 'T16: dành cho khán giả từ đủ 16 tuổi',
            T18: 'T18: dành cho khán giả từ đủ 18 tuổi'
        };
        return map[code] || `Độ tuổi ${code}`;
    }

    /**
     * Tạo HTML cho 1 thẻ phim (Không lặp ngày khởi chiếu, không cắt cụt "6 suất sắ..." trên mobile)
     */
    function renderMovieCardHtml(movie) {
        const isNowShowing = movie.status === 'now_showing';
        const statusLabel = isNowShowing ? 'Đang chiếu' : 'Sắp chiếu';
        const count = Number(movie.upcoming_showtimes_count || 0);
        const relDateVi = e(formatDateVi(movie.release_date));

        const showtimeHtml = isNowShowing
            ? (count > 0
                ? `<span class="pill-desktop">${count} suất sắp chiếu</span><span class="pill-mobile">${count} suất</span>`
                : '<span class="pill-desktop">Tạm hết suất hôm nay</span><span class="pill-mobile">Hết suất hôm nay</span>')
            : `<span class="pill-desktop">Khởi chiếu ${relDateVi}</span><span class="pill-mobile">KC: ${relDateVi}</span>`;

        return `
            <article class="movie-card">
                <a href="movie.html?id=${Number(movie.id)}" class="movie-poster-wrap">
                    <img
                        src="${e(movie.poster_url)}"
                        alt="${e(movie.title)}"
                        class="movie-poster"
                        loading="lazy"
                        onerror="this.onerror=null;this.src='assets/img/no-poster.png';"
                    >
                    <span class="age-badge age-${e(movie.age_rating)}" title="${e(ageRatingHint(movie.age_rating))}">${e(movie.age_rating)}</span>
                    <span class="status-ribbon ${e(movie.status)}">${statusLabel}</span>
                </a>
                <div class="movie-card-body">
                    <a href="movie.html?id=${Number(movie.id)}">
                        <h3 class="movie-card-title">${e(movie.title)}</h3>
                    </a>
                    <div class="movie-meta-list">
                        ${e(movie.genre)} • ${Number(movie.duration_minutes)} phút
                    </div>
                    <div class="movie-card-footer">
                        <span class="showtime-count-pill">${showtimeHtml}</span>
                        <a href="movie.html?id=${Number(movie.id)}" class="btn ${isNowShowing ? 'btn-primary' : 'btn-outline'} btn-sm">
                            ${isNowShowing ? 'Chọn suất' : 'Xem phim'}
                        </a>
                    </div>
                </div>
            </article>
        `;
    }

    /**
     * Tạo HTML cho 1 chip giờ chiếu phân tầng thị giác (giờ nổi bật, chấm trạng thái + chữ)
     */
    function renderShowtimeSlotHtml(st, showDateBadge = false) {
        const avail = Number(st.available_seats);
        const datePrefix = showDateBadge ? `${e(formatDateVi(st.show_date))} • ` : '';
        const topRightHtml = st.time_slot === 'morning'
            ? '<span class="screen-badge morning-good">Sáng giá tốt</span>'
            : `<span class="slot-end-clock">~ ${e(st.end_clock)}</span>`;

        let cardModifier = '';
        let seatStatusClass = '';
        let seatStatusLabel = `Còn ${avail} ghế`;

        if (avail === 0) {
            cardModifier = 'is-sold-out';
            seatStatusClass = 'empty';
            seatStatusLabel = 'Hết ghế';
        } else if (avail <= 8) {
            cardModifier = 'is-low-seats';
            seatStatusClass = 'low';
            seatStatusLabel = `Còn ${avail} ghế`;
        }

        const shortRoom = String(st.room_name || '').replace('Phòng ', 'P.');

        return `
            <a href="booking.html?showtime_id=${Number(st.showtime_id)}" class="showtime-slot-card ${cardModifier}">
                <div class="slot-time-row">
                    <span class="slot-start-clock">${e(st.start_clock)}</span>
                    ${topRightHtml}
                </div>
                <div class="slot-room-row" title="${e(st.room_name)} — ${e(st.screen_type)}">
                    <span>${e(shortRoom)}</span>
                    <span class="slot-room-sep">•</span>
                    <span>${e(st.screen_type)}</span>
                </div>
                <div class="slot-bottom-row">
                    <span class="slot-price" title="${e(st.time_slot_label)}">
                        ${datePrefix}Từ ${formatCurrency(st.standard_price)}
                    </span>
                    <span class="slot-seats ${seatStatusClass}">
                        <span class="slot-status-dot" aria-hidden="true"></span>
                        <span>${seatStatusLabel}</span>
                    </span>
                </div>
            </a>
        `;
    }

    /* ========================================================================
     * PHẦN 1: TRANG CHỦ (public/index.html)
     * ======================================================================== */
    async function initHomePage() {
        const moviesRes = await CineGoAPI.request('movies.php?action=list&status=all');
        const nowShowingGrid = document.getElementById('nowShowingGrid');
        const comingSoonGrid = document.getElementById('comingSoonGrid');
        const heroFeatureBox = document.getElementById('heroFeatureBox');
        const heroBackdropImg = document.getElementById('heroBackdropImg');

        if (moviesRes.success && Array.isArray(moviesRes.data.movies)) {
            const allMovies = moviesRes.data.movies;
            const nowShowing = allMovies.filter((m) => m.status === 'now_showing');
            const comingSoon = allMovies.filter((m) => m.status === 'coming_soon');

            if (nowShowing.length > 0 && heroFeatureBox) {
                const featured = [...nowShowing].sort(
                    (a, b) => Number(b.upcoming_showtimes_count) - Number(a.upcoming_showtimes_count)
                )[0];

                if (heroBackdropImg && featured.poster_url) {
                    heroBackdropImg.src = featured.poster_url;
                }

                heroFeatureBox.innerHTML = `
                    <img
                        src="${e(featured.poster_url)}"
                        alt="${e(featured.title)}"
                        class="hero-feature-poster"
                        onerror="this.onerror=null;this.src='assets/img/no-poster.png';"
                    >
                    <div class="hero-feature-info">
                        <span class="hero-feature-eyebrow">Phim tiêu điểm • ${Number(featured.upcoming_showtimes_count)} suất</span>
                        <h3 class="hero-feature-title">${e(featured.title)}</h3>
                        <p class="hero-feature-meta">
                            ${e(featured.genre)} • ${Number(featured.duration_minutes)} phút • ${e(featured.age_rating)}
                        </p>
                    </div>
                    <a href="movie.html?id=${Number(featured.id)}" class="hero-feature-action">
                        Chọn suất →
                    </a>
                `;
            }

            nowShowingGrid.innerHTML = nowShowing.length > 0
                ? nowShowing.map(renderMovieCardHtml).join('')
                : CineGoAPI.renderEmptyState('Hiện chưa có phim đang chiếu', 'Lịch phim mới sẽ được cập nhật sớm tại rạp.', '', true);

            comingSoonGrid.innerHTML = comingSoon.length > 0
                ? comingSoon.map(renderMovieCardHtml).join('')
                : CineGoAPI.renderEmptyState('Hiện chưa có phim sắp chiếu', 'Mời bạn xem các bộ phim đang mở bán suất chiếu hôm nay.', '', true);
        } else {
            if (heroFeatureBox) {
                const heroLink = heroFeatureBox.querySelector('a');
                if (heroLink) {
                    heroLink.textContent = 'Xem phim →';
                    heroLink.href = 'movies.html';
                }
            }
            if (nowShowingGrid) {
                nowShowingGrid.innerHTML = CineGoAPI.renderErrorState(moviesRes.message, 'Thử tải lại trang', true);
            }
            if (comingSoonGrid) {
                comingSoonGrid.innerHTML = CineGoAPI.renderErrorState(moviesRes.message, 'Thử tải lại trang', true);
            }
        }

        initHeroHoldSimulation();
        await loadHomeScheduleByDate('');
    }

    /**
     * Kịch bản minh họa trực quan trên Hero (CSS + JS thuần, 3 bước x 2.1 giây):
     * Bước 1: A chạm ghế C3 -> C3 chuyển sang "đang giữ" màu vàng, vòng đếm 05:00 bắt đầu chạy
     * Bước 2: B thử chạm đúng C3 -> C3 rung nhẹ, hiện "Ghế đang có người giữ", B bị từ chối
     * Bước 3: B chọn ghế C4 -> thành công, màu xanh dương
     * Tự dừng khi bật prefers-reduced-motion (hiện tĩnh Bước 2) hoặc khi ẩn tab (document.hidden).
     */
    function initHeroHoldSimulation() {
        const seatC3 = document.getElementById('heroSeatC3');
        const seatC4 = document.getElementById('heroSeatC4');
        const timerEl = document.getElementById('heroSimTimer');
        const timerCircle = document.getElementById('heroSimTimerCircle');
        const storyEl = document.getElementById('heroSimStory');
        const actorA = document.getElementById('heroActorA');
        const actorB = document.getElementById('heroActorB');
        const actorAStatus = document.getElementById('heroActorAStatus');
        const actorBStatus = document.getElementById('heroActorBStatus');
        const btnToggleMech = document.getElementById('btnToggleMechanism');
        const mechPanel = document.getElementById('heroMechanismPanel');

        if (!seatC3 || !seatC4 || !timerEl || !storyEl) return;

        if (btnToggleMech && mechPanel) {
            btnToggleMech.addEventListener('click', () => {
                const willOpen = mechPanel.classList.contains('is-hidden');
                mechPanel.classList.toggle('is-hidden', !willOpen);
                storyEl.classList.toggle('is-hidden', willOpen);
                btnToggleMech.setAttribute('aria-expanded', willOpen ? 'true' : 'false');
                btnToggleMech.textContent = willOpen ? 'Đóng cơ chế' : 'Xem cơ chế';
            });
        }

        const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
        const RING_CIRCUMFERENCE = 119.38; // 2 * Math.PI * 19
        let stepIndex = 0;
        let secElapsed = 0;
        let stepTimerId = null;
        let clockTimerId = null;

        function updateTimerUi(elapsed) {
            const secLeft = Math.max(288, 300 - elapsed);
            const mm = String(Math.floor(secLeft / 60)).padStart(2, '0');
            const ss = String(secLeft % 60).padStart(2, '0');
            timerEl.textContent = `${mm}:${ss}`;
            if (timerCircle) {
                const ratio = (300 - secLeft) / 24;
                const offset = Math.min(28, Math.round(RING_CIRCUMFERENCE * ratio * 0.22));
                timerCircle.style.strokeDashoffset = String(offset);
            }
        }

        function renderStep(step) {
            const isNarrow = window.innerWidth <= 520;
            if (step === 0) {
                secElapsed = 0;
                updateTimerUi(secElapsed);
                seatC3.className = 'hero-mini-seat is-held-a';
                seatC3.setAttribute('data-actor', 'A');
                seatC4.className = 'hero-mini-seat';
                seatC4.removeAttribute('data-actor');
                if (actorA) actorA.className = 'hero-actor-chip actor-a is-active';
                if (actorB) actorB.className = 'hero-actor-chip actor-b';
                if (actorAStatus) actorAStatus.textContent = 'Đang giữ C3';
                if (actorBStatus) actorBStatus.textContent = 'Đang tìm chỗ';
                storyEl.className = storyEl.classList.contains('is-hidden')
                    ? 'hero-sim-story step-1 is-hidden'
                    : 'hero-sim-story step-1';
                storyEl.textContent = isNarrow
                    ? 'A chạm C3 • Giữ 05:00'
                    : 'Bước 1: A chạm ghế C3 • Giữ chỗ riêng 05:00';
            } else if (step === 1) {
                seatC3.className = 'hero-mini-seat is-held-a is-rejected-b';
                seatC3.setAttribute('data-actor', 'A');
                seatC4.className = 'hero-mini-seat';
                seatC4.removeAttribute('data-actor');
                if (actorA) actorA.className = 'hero-actor-chip actor-a is-active';
                if (actorB) actorB.className = 'hero-actor-chip actor-b is-rejected';
                if (actorAStatus) actorAStatus.textContent = 'Đang giữ C3';
                if (actorBStatus) actorBStatus.textContent = 'Bị từ chối C3';
                storyEl.className = storyEl.classList.contains('is-hidden')
                    ? 'hero-sim-story step-2 is-hidden'
                    : 'hero-sim-story step-2';
                storyEl.textContent = isNarrow
                    ? 'Ghế đang có người giữ'
                    : 'Bước 2: B chạm trùng C3 • Ghế đang có người giữ';
            } else {
                seatC3.className = 'hero-mini-seat is-held-a';
                seatC3.setAttribute('data-actor', 'A');
                seatC4.className = 'hero-mini-seat is-held-b';
                seatC4.setAttribute('data-actor', 'B');
                if (actorA) actorA.className = 'hero-actor-chip actor-a is-active';
                if (actorB) actorB.className = 'hero-actor-chip actor-b is-active';
                if (actorAStatus) actorAStatus.textContent = 'Đang giữ C3';
                if (actorBStatus) actorBStatus.textContent = 'Đã giữ ghế C4';
                storyEl.className = storyEl.classList.contains('is-hidden')
                    ? 'hero-sim-story step-3 is-hidden'
                    : 'hero-sim-story step-3';
                storyEl.textContent = isNarrow
                    ? 'B chọn C4 • Thành công'
                    : 'Bước 3: B chọn ghế C4 • Giữ chỗ thành công';
            }
        }

        function stopLoop() {
            if (stepTimerId !== null) {
                clearInterval(stepTimerId);
                stepTimerId = null;
            }
            if (clockTimerId !== null) {
                clearInterval(clockTimerId);
                clockTimerId = null;
            }
        }

        function startLoopIfAllowed() {
            stopLoop();
            if (motionQuery.matches) {
                secElapsed = 2;
                updateTimerUi(secElapsed);
                renderStep(1);
                return;
            }
            if (document.hidden) {
                return;
            }
            renderStep(stepIndex);
            clockTimerId = setInterval(() => {
                secElapsed = (secElapsed + 1) % 7;
                updateTimerUi(secElapsed);
            }, 1000);
            stepTimerId = setInterval(() => {
                stepIndex = (stepIndex + 1) % 3;
                renderStep(stepIndex);
            }, 2100);
        }

        document.addEventListener('visibilitychange', startLoopIfAllowed);
        if (typeof motionQuery.addEventListener === 'function') {
            motionQuery.addEventListener('change', startLoopIfAllowed);
        }
        startLoopIfAllowed();
    }

    async function loadHomeScheduleByDate(dateStr) {
        const homeDateTabs = document.getElementById('homeDateTabs');
        const homeScheduleContainer = document.getElementById('homeScheduleContainer');

        homeScheduleContainer.innerHTML = CineGoAPI.renderLoadingState('Đang tải lịch chiếu theo ngày...');

        const query = dateStr ? `showtimes.php?date=${encodeURIComponent(dateStr)}` : 'showtimes.php';
        const res = await CineGoAPI.request(query);

        if (!res.success) {
            homeScheduleContainer.innerHTML = CineGoAPI.renderErrorState(res.message);
            return;
        }

        const selectedDate = res.data.selected_date;
        const dateTabs = res.data.date_tabs || [];
        const showtimes = res.data.showtimes || [];

        homeDateTabs.innerHTML = dateTabs.map((tab) => `
            <button
                type="button"
                class="date-tab-item ${tab.date === selectedDate ? 'active' : ''}"
                data-date="${e(tab.date)}"
            >
                <span class="date-tab-day">${e(tab.day_label)}</span>
                <span class="date-tab-dm">${e(tab.display_dm)}</span>
            </button>
        `).join('');

        homeDateTabs.querySelectorAll('.date-tab-item').forEach((btn) => {
            btn.addEventListener('click', () => {
                loadHomeScheduleByDate(btn.getAttribute('data-date'));
            });
        });

        if (!dateStr && showtimes.length === 0 && dateTabs.length > 1) {
            await loadHomeScheduleByDate(dateTabs[1].date);
            return;
        }

        if (showtimes.length === 0) {
            homeScheduleContainer.innerHTML = CineGoAPI.renderEmptyState(
                `Chưa có suất chiếu mở bán ngày ${formatDateVi(selectedDate)}`,
                'Các suất chiếu trong ngày đã khép lại hoặc chưa xếp lịch. Mời bạn chọn <strong>Ngày mai</strong> hoặc các ngày kế tiếp trên thanh ngày chiếu phía trên.'
            );
            return;
        }

        const groupedByMovie = new Map();
        showtimes.forEach((st) => {
            if (!groupedByMovie.has(st.movie_id)) {
                groupedByMovie.set(st.movie_id, {
                    movie_id: st.movie_id,
                    movie_title: st.movie_title,
                    movie_genre: st.movie_genre,
                    duration_minutes: st.duration_minutes,
                    age_rating: st.age_rating,
                    poster_url: st.poster_url,
                    items: []
                });
            }
            groupedByMovie.get(st.movie_id).items.push(st);
        });

        let html = '';
        groupedByMovie.forEach((group) => {
            html += `
                <div class="movie-schedule-group">
                    <div class="schedule-movie-info">
                        <a href="movie.html?id=${Number(group.movie_id)}">
                            <img
                                src="${e(group.poster_url)}"
                                alt="${e(group.movie_title)}"
                                class="movie-schedule-thumb"
                                loading="lazy"
                                onerror="this.onerror=null;this.src='assets/img/no-poster.png';"
                            >
                        </a>
                        <div class="schedule-movie-head">
                            <div>
                                <span class="age-badge is-static age-${e(group.age_rating)}">${e(group.age_rating)}</span>
                            </div>
                            <a href="movie.html?id=${Number(group.movie_id)}">
                                <h3 class="schedule-movie-title">${e(group.movie_title)}</h3>
                            </a>
                            <p class="schedule-movie-meta">
                                ${e(group.movie_genre)} • ${Number(group.duration_minutes)} phút
                            </p>
                        </div>
                    </div>
                    <div class="showtime-slots-grid">
                        ${group.items.map((st) => renderShowtimeSlotHtml(st, false)).join('')}
                    </div>
                </div>
            `;
        });

        homeScheduleContainer.innerHTML = html;
    }

    /* ========================================================================
     * PHẦN 2: TRANG DANH SÁCH PHIM (public/movies.html)
     * ======================================================================== */
    async function initMoviesListPage() {
        const filterForm = document.getElementById('movieFilterForm');
        const filterKeyword = document.getElementById('filterKeyword');
        const filterStatus = document.getElementById('filterStatus');
        const filterAgeRating = document.getElementById('filterAgeRating');
        const btnReset = document.getElementById('btnResetMovieFilter');

        const urlParams = new URLSearchParams(window.location.search);
        if (urlParams.get('status')) {
            filterStatus.value = urlParams.get('status');
        }
        if (urlParams.get('q')) {
            filterKeyword.value = urlParams.get('q');
        }

        async function fetchAndRenderMovies() {
            const allMoviesGrid = document.getElementById('allMoviesGrid');
            const moviesCountBadge = document.getElementById('moviesCountBadge');
            allMoviesGrid.innerHTML = CineGoAPI.renderLoadingState('Đang tìm kiếm danh sách phim...', true);

            const params = new URLSearchParams({
                action: 'list',
                status: filterStatus.value,
                q: filterKeyword.value.trim(),
                age_rating: filterAgeRating.value
            });

            const res = await CineGoAPI.request(`movies.php?${params.toString()}`);
            if (!res.success) {
                moviesCountBadge.textContent = 'Tạm gián đoạn';
                allMoviesGrid.innerHTML = CineGoAPI.renderErrorState(res.message, 'Thử tải lại trang', true);
                return;
            }

            const movies = res.data.movies || [];
            moviesCountBadge.textContent = `${movies.length} bộ phim`;

            if (movies.length === 0) {
                allMoviesGrid.innerHTML = CineGoAPI.renderEmptyState(
                    'Không tìm thấy bộ phim phù hợp',
                    'Không có bộ phim nào khớp với từ khóa hoặc bộ lọc độ tuổi hiện tại. Bạn hãy thử từ khóa ngắn hơn hoặc đặt lại bộ lọc.',
                    '<button type="button" class="btn btn-outline btn-sm" id="btnEmptyResetFilter">Đặt lại bộ lọc</button>',
                    true
                );
                const btnEmptyReset = document.getElementById('btnEmptyResetFilter');
                if (btnEmptyReset) {
                    btnEmptyReset.addEventListener('click', () => btnReset.click());
                }
                return;
            }

            allMoviesGrid.innerHTML = movies.map(renderMovieCardHtml).join('');
        }

        filterForm.addEventListener('submit', (ev) => {
            ev.preventDefault();
            fetchAndRenderMovies();
        });

        filterStatus.addEventListener('change', fetchAndRenderMovies);
        filterAgeRating.addEventListener('change', fetchAndRenderMovies);

        btnReset.addEventListener('click', () => {
            filterKeyword.value = '';
            filterStatus.value = 'all';
            filterAgeRating.value = '';
            fetchAndRenderMovies();
        });

        await fetchAndRenderMovies();
    }

    /* ========================================================================
     * PHẦN 3: TRANG CHI TIẾT PHIM (public/movie.html?id=...)
     * ======================================================================== */
    async function initMovieDetailPage() {
        const urlParams = new URLSearchParams(window.location.search);
        const movieId = Number(urlParams.get('id') || 0);
        const detailContainer = document.getElementById('movieDetailContainer');
        const showtimesSection = document.getElementById('movieShowtimesSection');

        if (!movieId || movieId <= 0) {
            detailContainer.innerHTML = `
                <div class="empty-state">
                    Không tìm thấy mã phim hợp lệ trên đường dẫn.
                    <div class="empty-state-actions">
                        <a href="movies.html" class="btn btn-primary btn-sm">Xem danh sách phim</a>
                    </div>
                </div>
            `;
            showtimesSection.classList.add('is-hidden');
            return;
        }

        const res = await CineGoAPI.request(`movies.php?action=detail&id=${movieId}`);
        if (!res.success || !res.data.movie) {
            detailContainer.innerHTML = res.isNetworkError
                ? CineGoAPI.renderErrorState(res.message)
                : CineGoAPI.renderEmptyState(
                    res.message || 'Không tìm thấy thông tin bộ phim',
                    'Bộ phim có thể đã ngừng chiếu hoặc mã phim không tồn tại.',
                    '<a href="movies.html" class="btn btn-primary btn-sm">Quay lại danh sách phim</a>'
                );
            showtimesSection.classList.add('is-hidden');
            return;
        }

        const movie = res.data.movie;
        const availableDates = res.data.available_dates || [];
        document.title = `${movie.title} | CineGo Đà Nẵng`;

        const statusBadge = movie.status === 'now_showing'
            ? '<span class="status-ribbon is-static now_showing">Đang chiếu</span>'
            : '<span class="status-ribbon is-static coming_soon">Sắp chiếu</span>';

        const validTrailer = movie.trailer_url && /^https?:\/\//i.test(String(movie.trailer_url).trim())
            ? `<a href="${e(String(movie.trailer_url).trim())}" target="_blank" rel="noopener noreferrer" class="btn btn-outline">Xem Trailer</a>`
            : '';

        detailContainer.innerHTML = `
            <div class="movie-detail-stage">
                <img
                    src="${e(movie.poster_url)}"
                    alt=""
                    aria-hidden="true"
                    class="movie-detail-backdrop-img"
                    onerror="this.onerror=null;this.src='assets/img/no-poster.png';"
                >
                <div class="movie-detail-card">
                    <div class="movie-detail-poster-frame">
                        <img
                            src="${e(movie.poster_url)}"
                            alt="${e(movie.title)}"
                            class="movie-poster"
                            onerror="this.onerror=null;this.src='assets/img/no-poster.png';"
                        >
                    </div>
                    <div>
                        <div class="movie-badges-row">
                            <span class="age-badge is-static age-${e(movie.age_rating)}">Độ tuổi ${e(movie.age_rating)}</span>
                            ${statusBadge}
                        </div>
                        <p class="age-rating-note">${e(ageRatingHint(movie.age_rating))}</p>

                        <h1 class="movie-detail-title">${e(movie.title)}</h1>

                        <div class="info-grid">
                            <div>
                                <div class="info-item-label">Thể loại</div>
                                <div class="info-item-value">${e(movie.genre)}</div>
                            </div>
                            <div>
                                <div class="info-item-label">Thời lượng</div>
                                <div class="info-item-value">${Number(movie.duration_minutes)} phút</div>
                            </div>
                            <div>
                                <div class="info-item-label">Đạo diễn</div>
                                <div class="info-item-value">${e(movie.director)}</div>
                            </div>
                            <div>
                                <div class="info-item-label">Khởi chiếu</div>
                                <div class="info-item-value">${e(formatDateVi(movie.release_date))}</div>
                            </div>
                            <div class="info-item-wide">
                                <div class="info-item-label">Diễn viên chính</div>
                                <div class="info-item-value">${e(movie.cast_members)}</div>
                            </div>
                        </div>

                        <div class="movie-synopsis-heading">Tóm tắt nội dung</div>
                        <p class="movie-description-box">${e(movie.description)}</p>

                        <div class="hero-actions">
                            <a href="#movieShowtimesSection" class="btn btn-primary">Chọn suất chiếu</a>
                            ${validTrailer}
                        </div>
                    </div>
                </div>
            </div>
        `;

        const initialDate = availableDates.length > 0 ? availableDates[0].show_date : '';
        await loadMovieDetailShowtimes(movieId, initialDate);
    }

    async function loadMovieDetailShowtimes(movieId, dateStr) {
        const detailDateTabs = document.getElementById('detailDateTabs');
        const detailShowtimesContainer = document.getElementById('detailShowtimesContainer');

        detailShowtimesContainer.innerHTML = CineGoAPI.renderLoadingState('Đang tải suất chiếu...');

        const queryDate = dateStr || '';
        const endpoint = `showtimes.php?movie_id=${movieId}${queryDate ? `&date=${encodeURIComponent(queryDate)}` : ''}`;
        const res = await CineGoAPI.request(endpoint);

        if (!res.success) {
            detailShowtimesContainer.innerHTML = CineGoAPI.renderErrorState(res.message);
            return;
        }

        const selectedDate = res.data.selected_date;
        const dateTabs = res.data.date_tabs || [];
        const showtimes = res.data.showtimes || [];

        let tabsHtml = dateTabs.map((tab) => `
            <button
                type="button"
                class="date-tab-item ${tab.date === selectedDate ? 'active' : ''}"
                data-date="${e(tab.date)}"
            >
                <span class="date-tab-day">${e(tab.day_label)}</span>
                <span class="date-tab-dm">${e(tab.display_dm)}</span>
            </button>
        `).join('');

        tabsHtml += `
            <button
                type="button"
                class="date-tab-item ${selectedDate === 'all' ? 'active' : ''}"
                data-date="all"
            >
                <span class="date-tab-day">Lịch tổng hợp</span>
                <span class="date-tab-dm">Tất cả</span>
            </button>
        `;

        detailDateTabs.innerHTML = tabsHtml;

        detailDateTabs.querySelectorAll('.date-tab-item').forEach((btn) => {
            btn.addEventListener('click', () => {
                loadMovieDetailShowtimes(movieId, btn.getAttribute('data-date'));
            });
        });

        if (showtimes.length === 0) {
            detailShowtimesContainer.innerHTML = CineGoAPI.renderEmptyState(
                'Chưa có suất chiếu mở bán trong ngày này',
                'Bạn hãy chọn ngày khác trên thanh lịch hoặc bấm tab <strong>Tất cả</strong> để xem toàn bộ lịch chiếu sắp tới của phim.'
            );
            return;
        }

        detailShowtimesContainer.innerHTML = `
            <div class="showtime-slots-grid">
                ${showtimes.map((st) => renderShowtimeSlotHtml(st, selectedDate === 'all')).join('')}
            </div>
        `;
    }
});
