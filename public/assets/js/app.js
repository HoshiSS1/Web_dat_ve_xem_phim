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

    // Giải thích ngắn gọn 1 dòng (13px) đặt dưới tên phim ở lịch chiếu
    function ageRatingShortLine(code) {
        const map = {
            P: 'Phổ biến mọi độ tuổi',
            K: 'Dưới 13 tuổi cần giám hộ',
            T13: 'Khán giả từ đủ 13 tuổi',
            T16: 'Khán giả từ đủ 16 tuổi',
            T18: 'Khán giả từ đủ 18 tuổi'
        };
        return map[code] || `Độ tuổi ${code}`;
    }

    // Định dạng giờ kết thúc suất chiếu: nếu qua 00:00 sang ngày kế tiếp thì hiện "~ 01:05 (hôm sau)"
    function formatSlotEndDisplay(st) {
        const startDate = st.start_time ? String(st.start_time).trim().slice(0, 10) : '';
        const endDate = st.end_time ? String(st.end_time).trim().slice(0, 10) : '';
        const isNextDay = (startDate && endDate && endDate > startDate)
            || (st.end_clock && st.start_clock && String(st.end_clock) < String(st.start_clock));
        return isNextDay
            ? `~ ${e(st.end_clock)} (hôm sau)`
            : `~ ${e(st.end_clock)}`;
    }

    /**
     * Tạo HTML cho 1 chip giờ chiếu phân tầng thị giác (giờ nổi bật, chấm trạng thái + chữ)
     */
    function renderShowtimeSlotHtml(st, showDateBadge = false) {
        const avail = Number(st.available_seats);
        const datePrefix = showDateBadge ? `${e(formatDateVi(st.show_date))} • ` : '';
        const endText = formatSlotEndDisplay(st);
        const crossesMidnight = endText.includes('(hôm sau)');
        const topRightHtml = (st.time_slot === 'morning' && !crossesMidnight)
            ? '<span class="screen-badge morning-good">Sáng giá tốt</span>'
            : `<span class="slot-end-clock">${endText}</span>`;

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
    const homeMoviesById = new Map();

    async function initHomePage() {
        const moviesRes = await CineGoAPI.request('movies.php?action=list&status=all');
        const nowShowingGrid = document.getElementById('nowShowingGrid');
        const comingSoonGrid = document.getElementById('comingSoonGrid');
        const heroFeatureBox = document.getElementById('heroFeatureBox');
        const heroBackdropImg = document.getElementById('heroBackdropImg');

        if (moviesRes.success && Array.isArray(moviesRes.data.movies)) {
            const allMovies = moviesRes.data.movies;
            homeMoviesById.clear();
            allMovies.forEach((m) => homeMoviesById.set(Number(m.id), m));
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
        const rejectCallout = document.getElementById('heroRejectCallout');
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
        const RING_CIRCUMFERENCE = 169.65; // 2 * Math.PI * 27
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
                const offset = Math.min(38, Math.round(RING_CIRCUMFERENCE * ratio * 0.22));
                timerCircle.style.strokeDashoffset = String(offset);
            }
        }

        function renderStep(step) {
            const isNarrow = window.innerWidth <= 520;
            if (rejectCallout) {
                rejectCallout.classList.toggle('is-visible', step === 1);
            }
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
            const slotsHtml = group.items.map((st) => renderShowtimeSlotHtml(st, false)).join('');
            const movieMeta = homeMoviesById.get(Number(group.movie_id)) || null;
            const directorText = movieMeta && movieMeta.director ? movieMeta.director : 'Đang cập nhật';
            const castText = movieMeta && movieMeta.cast_members ? movieMeta.cast_members : 'Đang cập nhật';

            html += `
                <div class="movie-schedule-group">
                    <div class="schedule-movie-info">
                        <a href="movie.html?id=${Number(group.movie_id)}" class="schedule-poster-link">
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
                                <span class="age-badge is-static age-${e(group.age_rating)}" title="${e(ageRatingHint(group.age_rating))}">${e(group.age_rating)}</span>
                            </div>
                            <a href="movie.html?id=${Number(group.movie_id)}" class="schedule-title-link">
                                <h3 class="schedule-movie-title">${e(group.movie_title)}</h3>
                            </a>
                            <p class="schedule-movie-meta">
                                ${e(group.movie_genre)} • ${Number(group.duration_minutes)} phút
                            </p>
                            <p class="schedule-age-short" title="${e(ageRatingHint(group.age_rating))}">
                                ${e(ageRatingShortLine(group.age_rating))}
                            </p>
                        </div>
                    </div>

                    <div class="showtime-slots-grid">
                        ${slotsHtml}
                    </div>

                    <aside class="schedule-movie-aside" aria-label="Thông tin phim ${e(group.movie_title)}">
                        <div class="schedule-aside-body">
                            <p class="schedule-aside-row is-director">
                                <span class="schedule-aside-label">Đạo diễn:</span>
                                <strong>${e(directorText)}</strong>
                            </p>
                            <p class="schedule-aside-row is-cast" title="${e(castText)}">
                                <span class="schedule-aside-label">Diễn viên:</span>
                                <span>${e(castText)}</span>
                            </p>
                        </div>
                        <div class="schedule-aside-footer">
                            <a href="movie.html?id=${Number(group.movie_id)}#movieShowtimesSection" class="btn btn-outline btn-sm schedule-all-btn">
                                Xem tất cả suất của phim →
                            </a>
                        </div>
                    </aside>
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


/* ============================================================================
 * === [NÂNG CẤP ĐỒ ÁN - Ý TƯỞNG 1: DÒNG THỜI GIAN LỊCH CHIẾU] START ===
 * Cờ tắt nhanh: gán window.CINEGO_DISABLE_IDEA_1 = true trước khi tải trang
 * hoặc gọi window.CineGoToggleIdea1(true) trên Console để về giao diện cũ.
 * ============================================================================ */
(() => {
    function applyIdea1DisabledState() {
        document.documentElement.classList.add('cinego-disable-idea-1');
        const sw = document.getElementById('scheduleViewSwitch');
        const tl = document.getElementById('homeTimelineWrap');
        const list = document.getElementById('homeScheduleContainer');
        if (sw) sw.classList.add('is-hidden');
        if (tl) tl.classList.add('is-hidden');
        if (list) list.classList.remove('is-hidden');
    }

    window.CineGoToggleIdea1 = function (disable) {
        window.CINEGO_DISABLE_IDEA_1 = Boolean(disable);
        if (window.CINEGO_DISABLE_IDEA_1) {
            applyIdea1DisabledState();
        } else {
            document.documentElement.classList.remove('cinego-disable-idea-1');
            const sw = document.getElementById('scheduleViewSwitch');
            if (sw) sw.classList.remove('is-hidden');
        }
    };

    if (window.CINEGO_DISABLE_IDEA_1) {
        applyIdea1DisabledState();
        document.addEventListener('DOMContentLoaded', applyIdea1DisabledState);
        return;
    }

    const timelineState = {
        mode: 'list', // 'list' | 'timeline'
        loading: true,
        error: '',
        selectedDate: '',
        showtimes: [],
        knownRooms: new Map(),
        showFullDay: false
    };

    function parseLocalTimestamp(sqlDateTime) {
        if (!sqlDateTime) return NaN;
        const clean = String(sqlDateTime).trim().replace(' ', 'T');
        return Date.parse(clean);
    }

    function getLocalTodayYmd() {
        const d = new Date();
        const yyyy = d.getFullYear();
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        return `${yyyy}-${mm}-${dd}`;
    }

    function syncScrollShadows() {
        const shell = document.getElementById('tlScrollShell');
        const vp = document.getElementById('tlScrollViewport');
        if (!shell || !vp) return;
        const maxScroll = vp.scrollWidth - vp.clientWidth;
        shell.classList.toggle('has-left-fade', vp.scrollLeft > 8);
        shell.classList.toggle('has-right-fade', maxScroll > 8 && vp.scrollLeft < maxScroll - 8);
    }

    function renderTimelineView() {
        const wrap = document.getElementById('homeTimelineWrap');
        if (!wrap || window.CINEGO_DISABLE_IDEA_1) return;
        const e = CineGoAPI.escapeHtml;

        if (timelineState.loading) {
            wrap.innerHTML = CineGoAPI.renderLoadingState('Đang dựng dòng thời gian lịch chiếu theo phòng...');
            return;
        }

        if (timelineState.error) {
            wrap.innerHTML = `
                <div class="empty-state state-card state-error" role="alert">
                    <div class="state-card-title">Không thể tải dòng thời gian lịch chiếu</div>
                    <p class="state-card-desc">${e(timelineState.error)}</p>
                    <div class="empty-state-actions">
                        <button type="button" class="btn btn-primary btn-sm" id="btnRetryTimelineLoad">Thử tải lại</button>
                    </div>
                </div>
            `;
            const retryBtn = document.getElementById('btnRetryTimelineLoad');
            if (retryBtn) {
                retryBtn.addEventListener('click', () => {
                    const activeTab = document.querySelector('#homeDateTabs .date-tab-item.active');
                    if (activeTab) activeTab.click();
                });
            }
            return;
        }

        const showtimes = timelineState.showtimes || [];
        const selectedDate = timelineState.selectedDate || getLocalTodayYmd();

        if (showtimes.length === 0) {
            wrap.innerHTML = CineGoAPI.renderEmptyState(
                `Chưa có suất chiếu mở bán ngày ${CineGoAPI.formatDateVi(selectedDate)}`,
                'Các suất chiếu trong ngày đã khép lại hoặc chưa xếp lịch. Mời bạn chọn <strong>Ngày mai</strong> hoặc các ngày kế tiếp trên thanh ngày chiếu phía trên.'
            );
            return;
        }

        const dayStartTs = parseLocalTimestamp(`${selectedDate} 00:00:00`);
        let fullDayStartHour = 9;
        const endHour = 24;

        showtimes.forEach((st) => {
            const stTs = parseLocalTimestamp(st.start_time);
            if (!Number.isNaN(stTs) && !Number.isNaN(dayStartTs)) {
                const startMin = Math.round((stTs - dayStartTs) / 60000);
                if (startMin < fullDayStartHour * 60) {
                    fullDayStartHour = Math.max(0, Math.floor(startMin / 60));
                }
            }
            if (st.room_id) {
                timelineState.knownRooms.set(Number(st.room_id), {
                    room_id: Number(st.room_id),
                    room_name: st.room_name,
                    screen_type: st.screen_type,
                    total_seats: Number(st.total_seats || 0)
                });
            }
        });

        const now = new Date();
        const isToday = selectedDate === getLocalTodayYmd();
        const collapsedStartHour = Math.min(22, Math.max(9, now.getHours() - 1));
        const canCollapsePast = isToday && collapsedStartHour > fullDayStartHour;
        const startHour = (canCollapsePast && !timelineState.showFullDay)
            ? collapsedStartHour
            : fullDayStartHour;

        const axisStartMin = startHour * 60;
        const axisEndMin = endHour * 60;
        const axisSpanMin = axisEndMin - axisStartMin;

        // Xây dựng danh sách phòng theo thứ tự room_id tăng dần
        const roomsMap = new Map();
        timelineState.knownRooms.forEach((rMeta, rId) => {
            roomsMap.set(rId, { ...rMeta, items: [] });
        });
        showtimes.forEach((st) => {
            const rId = Number(st.room_id);
            if (!roomsMap.has(rId)) {
                roomsMap.set(rId, {
                    room_id: rId,
                    room_name: st.room_name,
                    screen_type: st.screen_type,
                    total_seats: Number(st.total_seats || 0),
                    items: []
                });
            }
            roomsMap.get(rId).items.push(st);
        });

        const sortedRooms = Array.from(roomsMap.values()).sort((a, b) => a.room_id - b.room_id);

        // Vùng giờ đã qua & nhãn Hiện tại đặt ở dải riêng phía trên hàng số giờ (0% che khuất nhãn giờ)
        let pastCurtainHtml = '';
        let nowLaneHtml = '';
        let hasNowMarker = false;
        if (isToday) {
            const nowMin = now.getHours() * 60 + now.getMinutes();
            if (nowMin > axisStartMin) {
                const clampedNowPct = Math.min(100, ((nowMin - axisStartMin) / axisSpanMin) * 100);
                pastCurtainHtml = `<div class="tl-past-curtain" style="width:${clampedNowPct.toFixed(3)}%" aria-hidden="true"></div>`;
                if (nowMin < axisEndMin) {
                    hasNowMarker = true;
                    const hh = String(now.getHours()).padStart(2, '0');
                    const mm = String(now.getMinutes()).padStart(2, '0');
                    const edgeCls = clampedNowPct < 8 ? 'is-edge-left' : (clampedNowPct > 92 ? 'is-edge-right' : '');
                    nowLaneHtml = `
                        <div class="tl-now-lane">
                            <span class="tl-now-badge ${edgeCls}" style="left:${clampedNowPct.toFixed(3)}%">Hiện tại ${hh}:${mm}</span>
                        </div>
                    `;
                }
            }
        }

        // Vạch chia giờ từ startHour đến 24h (nằm ở dải dưới độc lập với nhãn Hiện tại)
        let rulerTicksHtml = '';
        let gridLinesHtml = '';
        for (let h = startHour; h <= endHour; h++) {
            const pct = ((h * 60 - axisStartMin) / axisSpanMin) * 100;
            const posClass = h === startHour ? 'is-first' : (h === endHour ? 'is-last' : '');
            rulerTicksHtml += `<span class="tl-hour-tick ${posClass}" style="left:${pct.toFixed(3)}%">${h}h</span>`;
            if (h > startHour && h < endHour) {
                gridLinesHtml += `<span class="tl-grid-line" style="left:${pct.toFixed(3)}%"></span>`;
            }
        }

        const nowMs = now.getTime();
        const roomRowsHtml = sortedRooms.map((room) => {
            const visibleItems = room.items.filter((st) => {
                const sTs = parseLocalTimestamp(st.start_time);
                const eTs = parseLocalTimestamp(st.end_time);
                const rStart = !Number.isNaN(sTs) && !Number.isNaN(dayStartTs)
                    ? Math.round((sTs - dayStartTs) / 60000)
                    : axisStartMin;
                const dur = (!Number.isNaN(eTs) && !Number.isNaN(sTs) && eTs > sTs)
                    ? Math.round((eTs - sTs) / 60000)
                    : Math.max(60, Number(st.duration_minutes || 90));
                return (rStart + dur) > axisStartMin;
            });

            const blocksHtml = visibleItems.map((st) => {
                const sTs = parseLocalTimestamp(st.start_time);
                const eTs = parseLocalTimestamp(st.end_time);
                const rawStartMin = !Number.isNaN(sTs) && !Number.isNaN(dayStartTs)
                    ? Math.round((sTs - dayStartTs) / 60000)
                    : axisStartMin;
                const durationMin = (!Number.isNaN(eTs) && !Number.isNaN(sTs) && eTs > sTs)
                    ? Math.round((eTs - sTs) / 60000)
                    : Math.max(60, Number(st.duration_minutes || 90));
                const rawEndMin = rawStartMin + durationMin;

                const startDatePart = st.start_time ? String(st.start_time).trim().slice(0, 10) : '';
                const endDatePart = st.end_time ? String(st.end_time).trim().slice(0, 10) : '';
                const crossesMidnight = rawEndMin > axisEndMin
                    || (startDatePart && endDatePart && endDatePart > startDatePart)
                    || (st.end_clock && st.start_clock && String(st.end_clock) < String(st.start_clock));

                const visStart = Math.max(axisStartMin, Math.min(axisEndMin - 30, rawStartMin));
                const visEnd = crossesMidnight
                    ? axisEndMin
                    : Math.min(axisEndMin, Math.max(visStart + 35, rawEndMin));
                const leftPct = ((visStart - axisStartMin) / axisSpanMin) * 100;
                const widthPct = crossesMidnight
                    ? Math.max(0, 100 - leftPct)
                    : Math.min(100 - leftPct, ((visEnd - visStart) / axisSpanMin) * 100);

                const isPast = !Number.isNaN(sTs) && sTs <= nowMs;
                const avail = Math.max(0, Number(st.available_seats || 0));
                const total = Math.max(avail, Number(st.total_seats || 0));
                const stateCls = [
                    isPast ? 'is-past' : (avail === 0 ? 'is-soldout' : (avail <= 10 ? 'is-low' : '')),
                    crossesMidnight ? 'is-overnight' : ''
                ].filter(Boolean).join(' ');

                // Ưu tiên trong khối: giờ bắt đầu (+ → hôm sau nếu qua 00:00), tên phim (cắt …), số ghế ngắn gọn ("48 ghế")
                const timeHtml = crossesMidnight
                    ? `${e(st.start_clock)} <em class="tl-overnight-flag">→ hôm sau</em>`
                    : `${e(st.start_clock)}`;
                const seatShortLabel = isPast
                    ? 'Đã qua giờ'
                    : (avail === 0 ? 'Hết ghế' : `${avail} ghế`);

                const realEndNote = crossesMidnight
                    ? `${st.end_clock} (hôm sau)`
                    : `${st.end_clock}`;
                const tooltip = `${st.movie_title} (${st.age_rating}) • ${st.start_clock} – ${realEndNote} • ${room.room_name} (${room.screen_type}) • ${isPast ? 'Đã qua giờ mở bán' : `Còn ${avail}/${total} ghế`}`;
                const posStyle = `left:${leftPct.toFixed(3)}%;width:${widthPct.toFixed(3)}%;`;

                if (isPast) {
                    return `
                        <div class="tl-slot-block ${stateCls}" style="${posStyle}" title="${e(tooltip)}" aria-disabled="true">
                            <span class="tl-slot-time">${timeHtml}</span>
                            <strong class="tl-slot-title">${e(st.movie_title)}</strong>
                            <span class="tl-slot-seats">${e(seatShortLabel)}</span>
                        </div>
                    `;
                }

                return `
                    <a
                        href="booking.html?showtime_id=${Number(st.showtime_id)}"
                        class="tl-slot-block ${stateCls}"
                        style="${posStyle}"
                        title="${e(tooltip)}"
                    >
                        <span class="tl-slot-time">${timeHtml}</span>
                        <strong class="tl-slot-title">${e(st.movie_title)}</strong>
                        <span class="tl-slot-seats">${e(seatShortLabel)}</span>
                    </a>
                `;
            }).join('');

            const emptyRoomHtml = visibleItems.length === 0
                ? '<div class="tl-room-empty-note">Không còn suất mở bán trong khung giờ này.</div>'
                : '';

            return `
                <div class="tl-room-row">
                    <div class="tl-room-cell">
                        <div class="tl-room-name">${e(room.room_name)}</div>
                        <div class="tl-room-meta">${e(room.screen_type)}${room.total_seats ? ` • ${room.total_seats} ghế` : ''}</div>
                    </div>
                    <div class="tl-room-track">
                        ${gridLinesHtml}
                        ${pastCurtainHtml}
                        ${blocksHtml}
                        ${emptyRoomHtml}
                    </div>
                </div>
            `;
        }).join('');

        const axisLabel = `${startHour}h–${endHour}h`;
        const fullDayToggleHtml = canCollapsePast
            ? `<button type="button" id="btnTlToggleFullDay" class="btn btn-outline btn-sm tl-fullday-btn">
                   ${timelineState.showFullDay ? `Thu gọn quá khứ (${collapsedStartHour}h–24h)` : 'Hiện cả ngày'}
               </button>`
            : '';

        wrap.innerHTML = `
            <div class="tl-panel-card">
                <div class="tl-top-meta">
                    <div class="tl-top-left">
                        <span>Trục giờ <strong>${e(axisLabel)}</strong> ngày <strong>${e(CineGoAPI.formatDateVi(selectedDate))}</strong> — bấm khối suất chiếu để chọn ghế.</span>
                        ${fullDayToggleHtml}
                    </div>
                    <div class="tl-legend-list" aria-hidden="true">
                        <span class="tl-legend-item"><i class="tl-dot tl-dot-open"></i> Đang mở bán</span>
                        <span class="tl-legend-item"><i class="tl-dot tl-dot-low"></i> Sắp đầy (&le; 10 ghế)</span>
                        <span class="tl-legend-item"><i class="tl-dot tl-dot-past"></i> Đã qua giờ</span>
                    </div>
                </div>

                <div class="tl-scroll-hint" aria-hidden="true">
                    <span>⇄ Vuốt ngang để xem trọn dòng thời gian (${e(axisLabel)})</span>
                </div>

                <div class="tl-scroll-shell" id="tlScrollShell">
                    <div class="tl-edge-fade tl-fade-left" aria-hidden="true"></div>
                    <div class="tl-edge-fade tl-fade-right" aria-hidden="true"></div>
                    <div class="tl-scroll-viewport" id="tlScrollViewport">
                        <div class="tl-matrix">
                            <div class="tl-axis-row ${hasNowMarker ? 'has-now-lane' : ''}">
                                <div class="tl-corner-cell">Phòng chiếu</div>
                                <div class="tl-hours-ruler">
                                    ${nowLaneHtml}
                                    <div class="tl-ticks-lane">
                                        ${rulerTicksHtml}
                                    </div>
                                </div>
                            </div>
                            ${roomRowsHtml}
                        </div>
                    </div>
                </div>

                <p class="tl-footnote">
                    Ghi chú: Di chuột (hoặc chạm giữ) lên khối suất chiếu để xem đầy đủ giờ kết thúc thực tế và thông tin phòng chiếu.
                </p>
            </div>
        `;

        const btnToggleFull = document.getElementById('btnTlToggleFullDay');
        if (btnToggleFull) {
            btnToggleFull.addEventListener('click', () => {
                timelineState.showFullDay = !timelineState.showFullDay;
                renderTimelineView();
            });
        }

        const vp = document.getElementById('tlScrollViewport');
        if (vp) {
            vp.addEventListener('scroll', syncScrollShadows, { passive: true });
            requestAnimationFrame(syncScrollShadows);
        }
    }

    // Bọc thụ động CineGoAPI.request trên Trang chủ để dùng chung 100% phản hồi từ showtimes.php (không gọi lặp API)
    if (typeof CineGoAPI !== 'undefined' && typeof CineGoAPI.request === 'function') {
        const origRequest = CineGoAPI.request;
        CineGoAPI.request = async function (endpoint, options = {}) {
            const ep = String(endpoint || '');
            const isHomePage = document.body && document.body.getAttribute('data-page') === 'home';
            const isDailyShowtimes = isHomePage && ep.startsWith('showtimes.php') && !ep.includes('movie_id=');

            if (isDailyShowtimes && !window.CINEGO_DISABLE_IDEA_1) {
                timelineState.loading = true;
                timelineState.error = '';
                renderTimelineView();
            }

            const res = await origRequest.call(this, endpoint, options);

            if (isDailyShowtimes && !window.CINEGO_DISABLE_IDEA_1) {
                timelineState.loading = false;
                if (!res.success) {
                    timelineState.error = res.message || 'Lỗi tải dữ liệu lịch chiếu.';
                } else if (res.data) {
                    timelineState.selectedDate = res.data.selected_date || '';
                    timelineState.showtimes = Array.isArray(res.data.showtimes) ? res.data.showtimes : [];
                }
                renderTimelineView();
            }

            return res;
        };
    }

    document.addEventListener('DOMContentLoaded', () => {
        if (window.CINEGO_DISABLE_IDEA_1) {
            applyIdea1DisabledState();
            return;
        }
        if ((document.body.getAttribute('data-page') || 'home') !== 'home') return;

        const btnList = document.getElementById('btnScheduleViewList');
        const btnTimeline = document.getElementById('btnScheduleViewTimeline');
        const listContainer = document.getElementById('homeScheduleContainer');
        const timelineWrap = document.getElementById('homeTimelineWrap');
        if (!btnList || !btnTimeline || !listContainer || !timelineWrap) return;

        function setScheduleViewMode(mode) {
            timelineState.mode = mode === 'timeline' ? 'timeline' : 'list';
            const isTimeline = timelineState.mode === 'timeline';

            btnList.classList.toggle('active', !isTimeline);
            btnList.setAttribute('aria-selected', isTimeline ? 'false' : 'true');

            btnTimeline.classList.toggle('active', isTimeline);
            btnTimeline.setAttribute('aria-selected', isTimeline ? 'true' : 'false');

            listContainer.classList.toggle('is-hidden', isTimeline);
            timelineWrap.classList.toggle('is-hidden', !isTimeline);

            if (isTimeline) {
                renderTimelineView();
                requestAnimationFrame(syncScrollShadows);
            }
        }

        btnList.addEventListener('click', () => setScheduleViewMode('list'));
        btnTimeline.addEventListener('click', () => setScheduleViewMode('timeline'));
        window.addEventListener('resize', () => {
            if (timelineState.mode === 'timeline') {
                syncScrollShadows();
            }
        });

        // Tự cập nhật làm mờ suất vừa qua giờ mỗi 30 giây khi tab đang mở
        setInterval(() => {
            if (!document.hidden && !window.CINEGO_DISABLE_IDEA_1 && timelineState.mode === 'timeline' && !timelineState.loading) {
                renderTimelineView();
            }
        }, 30000);
    });
})();
/* === [NÂNG CẤP ĐỒ ÁN - Ý TƯỞNG 1] END === */
