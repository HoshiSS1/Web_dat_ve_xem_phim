// public/assets/js/app.js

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
        return Number(amount || 0).toLocaleString('vi-VN') + '\u00A0đ';
    }

    function normalizeSlotLabel(lbl) {
        const map = {
            'Suất Sáng': 'Suất sáng',
            'Suất Chiều': 'Suất chiều',
            'Suất Tối': 'Suất tối',
            'Cuối Tuần': 'Cuối tuần',
            'Tiêu Chuẩn': 'Tiêu chuẩn'
        };
        return map[lbl] || String(lbl || '');
    }

    function normalizeDayLabel(lbl) {
        return String(lbl || '').replace('Chủ Nhật', 'Chủ nhật');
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
                ? `<span class="pill-desktop">${count}\u00A0suất sắp chiếu</span><span class="pill-mobile">${count}\u00A0suất</span>`
                : '<span class="pill-desktop">Tạm hết suất hôm nay</span><span class="pill-mobile">Hết suất hôm nay</span>')
            : `<span class="pill-desktop">Khởi chiếu ${relDateVi}</span><span class="pill-mobile">Khởi chiếu ${relDateVi}</span>`;

        return `
            <article class="movie-card">
                <a href="movie.html?id=${Number(movie.id)}" class="movie-poster-wrap">
                    <img
                        src="${e(CineGoAPI.resolvePosterUrl(movie.poster_url))}"
                        alt="${e(movie.title)}"
                        class="movie-poster"
                        loading="lazy"
                        onerror="this.onerror=null;this.src='assets/img/no-poster.png';"
                    >
                    <span class="age-badge age-${e(movie.age_rating)}" title="${e(ageRatingHint(movie.age_rating))}">${e(movie.age_rating)}</span>
                    ${movie.is_hot ? '<span class="hot-badge" title="Phim có doanh thu cao nhất">HOT</span>' : ''}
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

    // Giải thích ngắn gọn 1 dòng (13px) cạnh nhãn độ tuổi để không bao giờ xuống dòng
    function ageRatingShortLine(code) {
        const map = {
            P: 'Mọi độ tuổi',
            K: 'Dưới 13 tuổi (có giám hộ)',
            T13: 'Từ đủ 13 tuổi',
            T16: 'Từ đủ 16 tuổi',
            T18: 'Từ đủ 18 tuổi'
        };
        return map[code] || `Độ tuổi ${code}`;
    }

    /**
     * Cắt danh sách tên (Đạo diễn / Diễn viên) theo ranh giới trọn từng tên (ngăn cách bởi dấu phẩy),
     * không để cắt ngang giữa chừng một tên người và không tách nhãn khỏi nội dung.
     */
    function fitScheduleCreditRows(containerEl) {
        const root = containerEl || document.getElementById('homeScheduleContainer');
        if (!root) return;
        root.querySelectorAll('.schedule-credit-row[data-raw]').forEach((rowEl) => {
            const valEl = rowEl.querySelector('.schedule-credit-val');
            if (!valEl) return;
            const raw = rowEl.getAttribute('data-raw') || '';
            const names = raw.split(',').map((s) => s.trim()).filter(Boolean);
            if (names.length <= 1) {
                valEl.textContent = raw;
                return;
            }
            valEl.textContent = names.join(', ');
            if (rowEl.clientWidth === 0 || rowEl.scrollWidth <= rowEl.clientWidth + 1) {
                return;
            }
            for (let k = names.length - 1; k >= 1; k--) {
                valEl.textContent = `${names.slice(0, k).join(', ')}, …`;
                if (rowEl.scrollWidth <= rowEl.clientWidth + 1) {
                    return;
                }
            }
        });
    }

    window.addEventListener('resize', () => {
        fitScheduleCreditRows();
    }, { passive: true });

    // Định dạng giờ kết thúc suất chiếu: nếu qua 00:00 sang ngày kế tiếp thì hiện "– 01:05 (hôm sau)"
    function formatSlotEndDisplay(st) {
        const startDate = st.start_time ? String(st.start_time).trim().slice(0, 10) : '';
        const endDate = st.end_time ? String(st.end_time).trim().slice(0, 10) : '';
        const isNextDay = (startDate && endDate && endDate > startDate)
            || (st.end_clock && st.start_clock && String(st.end_clock) < String(st.start_clock));
        return isNextDay
            ? `– ${e(st.end_clock)} (hôm sau)`
            : `– ${e(st.end_clock)}`;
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
        let seatStatusLabel = `Còn ${avail}\u00A0ghế`;

        if (avail === 0) {
            cardModifier = 'is-sold-out';
            seatStatusClass = 'empty';
            seatStatusLabel = 'Hết ghế';
        } else if (avail <= 8) {
            cardModifier = 'is-low-seats';
            seatStatusClass = 'low';
            seatStatusLabel = `Còn ${avail}\u00A0ghế`;
        }

        const roomDisplay = String(st.room_name || '');
        const slotTimeLabel = normalizeSlotLabel(st.time_slot_label);

        return `
            <a href="booking.html?showtime_id=${Number(st.showtime_id)}" class="showtime-slot-card ${cardModifier}">
                <div class="slot-time-row">
                    <span class="slot-start-clock">${e(st.start_clock)}</span>
                    ${topRightHtml}
                </div>
                <div class="slot-room-row" title="${e(st.room_name)} — ${e(st.screen_type)}">
                    <span>${e(roomDisplay)}</span>
                    <span class="slot-room-sep">•</span>
                    <span>${e(st.screen_type)}</span>
                </div>
                <div class="slot-bottom-row">
                    <span class="slot-price" title="${e(slotTimeLabel)}">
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

    function getAgeBadgeClass(code) {
        return `age-${String(code || 'P').toUpperCase()}`;
    }

    function renderHomeNowShowingCard(movie) {
        const age = String(movie.age_rating || 'P').toUpperCase();
        const posterSrc = CineGoAPI.resolvePosterUrl(movie.poster_url);
        return `
            <article class="home-movie-card">
                <a href="movie.html?id=${Number(movie.id)}" class="home-movie-poster">
                    <img
                        src="${e(posterSrc)}"
                        alt="${e(movie.title)}"
                        loading="lazy"
                        onerror="this.onerror=null;this.src='assets/img/no-poster.png';"
                    >
                    <span class="age-badge home-card-age ${getAgeBadgeClass(age)}">${e(age)}</span>
                    ${movie.is_hot ? '<span class="hot-badge" title="Phim có doanh thu cao nhất">HOT</span>' : ''}
                </a>
                <div class="home-movie-body">
                    <h3 class="home-movie-title">
                        <a href="movie.html?id=${Number(movie.id)}" title="${e(movie.title)}">${e(movie.title)}</a>
                    </h3>
                    <div class="home-movie-meta">${e(movie.genre)} · ${Number(movie.duration_minutes)} phút</div>
                    <a href="movie.html?id=${Number(movie.id)}#movieShowtimesSection" class="btn btn-primary btn-sm home-movie-book">Đặt vé</a>
                </div>
            </article>
        `;
    }

    function renderHomeComingSoonCard(movie) {
        const age = String(movie.age_rating || 'P').toUpperCase();
        const posterSrc = CineGoAPI.resolvePosterUrl(movie.poster_url);
        return `
            <article class="home-coming-card">
                <a href="movie.html?id=${Number(movie.id)}" class="home-coming-poster">
                    <img
                        src="${e(posterSrc)}"
                        alt="${e(movie.title)}"
                        loading="lazy"
                        onerror="this.onerror=null;this.src='assets/img/no-poster.png';"
                    >
                    <span class="age-badge home-card-age ${getAgeBadgeClass(age)}">${e(age)}</span>
                    ${movie.is_hot ? '<span class="hot-badge" title="Phim có doanh thu cao nhất">HOT</span>' : ''}
                </a>
                <h3 class="home-coming-title">
                    <a href="movie.html?id=${Number(movie.id)}" title="${e(movie.title)}">${e(movie.title)}</a>
                </h3>
                <div class="home-coming-date">Khởi chiếu ${e(formatDateVi(movie.release_date))}</div>
            </article>
        `;
    }

    async function initHomePage() {
        const moviesRes = await CineGoAPI.request('movies.php?action=list&status=all');
        const nowShowingGrid = document.getElementById('nowShowingGrid');
        const comingSoonGrid = document.getElementById('comingSoonGrid');

        if (moviesRes.success && Array.isArray(moviesRes.data.movies)) {
            const allMovies = moviesRes.data.movies;
            homeMoviesById.clear();
            allMovies.forEach((m) => homeMoviesById.set(Number(m.id), m));
            const nowShowing = allMovies.filter((m) => m.status === 'now_showing');
            const comingSoon = allMovies.filter((m) => m.status === 'coming_soon');

            initHomeSpotlight(nowShowing);

            nowShowingGrid.innerHTML = nowShowing.length > 0
                ? nowShowing.slice(0, 8).map(renderHomeNowShowingCard).join('')
                : CineGoAPI.renderEmptyState('Hiện chưa có phim đang chiếu', '', '', true);

            comingSoonGrid.innerHTML = comingSoon.length > 0
                ? comingSoon.slice(0, 5).map(renderHomeComingSoonCard).join('')
                : CineGoAPI.renderEmptyState('Hiện chưa có phim sắp chiếu', '', '', true);
        } else {
            if (nowShowingGrid) {
                nowShowingGrid.innerHTML = CineGoAPI.renderErrorState(moviesRes.message, 'Thử tải lại trang', true);
            }
            if (comingSoonGrid) {
                comingSoonGrid.innerHTML = CineGoAPI.renderErrorState(moviesRes.message, 'Thử tải lại trang', true);
            }
        }

        if (window.location.hash === '#scheduleSection') {
            requestAnimationFrame(() => CineGoAPI.scrollToSection('scheduleSection', false));
        }

        await loadHomeScheduleByDate('');

        if (window.location.hash === '#scheduleSection') {
            requestAnimationFrame(() => CineGoAPI.scrollToSection('scheduleSection', false));
        }
    }

    /**
     * Banner phim nổi bật kiểu kệ poster sân khấu: tự đổi mỗi 5 giây, có nút Trước / Sau và poster kế tiếp.
     */
    function initHomeSpotlight(nowShowingMovies) {
        const imgEl = document.getElementById('spotlightImg');
        const posterLinkEl = document.getElementById('spotlightPosterLink');
        const nextImgEl = document.getElementById('spotlightNextImg');
        const nextTitleEl = document.getElementById('spotlightNextTitle');
        const nextPosterBtn = document.getElementById('spotlightNextPosterBtn');
        const titleEl = document.getElementById('spotlightTitle');
        const metaEl = document.getElementById('spotlightMeta');
        const descEl = document.getElementById('spotlightDesc');
        const bookBtn = document.getElementById('spotlightBookBtn');
        const detailBtn = document.getElementById('spotlightDetailBtn');
        const prevBtn = document.getElementById('spotlightPrev');
        const nextBtn = document.getElementById('spotlightNext');
        const counterEl = document.getElementById('spotlightCounter');
        const dotsEl = document.getElementById('spotlightDots');

        if (!imgEl || !titleEl || !Array.isArray(nowShowingMovies) || nowShowingMovies.length === 0) {
            return;
        }

        const slides = [...nowShowingMovies]
            .sort((a, b) => Number(b.upcoming_showtimes_count) - Number(a.upcoming_showtimes_count))
            .slice(0, 6);

        let activeIdx = 0;
        let timerId = null;

        function pad2(n) {
            return String(n).padStart(2, '0');
        }

        function renderDots() {
            if (!dotsEl) return;
            dotsEl.innerHTML = slides.map((m, i) => `
                <button
                    type="button"
                    class="home-stage-dot-btn ${i === activeIdx ? 'is-active' : ''}"
                    data-slide-idx="${i}"
                    aria-label="Xem phim ${e(m.title)}"
                ></button>
            `).join('');
            dotsEl.querySelectorAll('button[data-slide-idx]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    activeIdx = Number(btn.getAttribute('data-slide-idx'));
                    renderSlide(activeIdx);
                    restartAutoplay();
                });
            });
        }

        function renderSlide(idx) {
            const movie = slides[idx];
            if (!movie) return;
            const nextMovie = slides[(idx + 1) % slides.length];
            const posterSrc = CineGoAPI.resolvePosterUrl(movie.poster_url);
            const age = String(movie.age_rating || 'P').toUpperCase();

            imgEl.src = posterSrc;
            imgEl.alt = movie.title;
            if (posterLinkEl) posterLinkEl.href = `movie.html?id=${Number(movie.id)}`;
            if (nextPosterBtn) {
                nextPosterBtn.classList.toggle('is-hidden', slides.length <= 1);
            }
            if (nextImgEl && nextMovie && slides.length > 1) {
                nextImgEl.src = CineGoAPI.resolvePosterUrl(nextMovie.poster_url);
                nextImgEl.alt = nextMovie.title;
            }
            if (nextTitleEl && nextMovie && slides.length > 1) {
                nextTitleEl.textContent = `${nextMovie.title} →`;
            }

            titleEl.textContent = movie.title;
            if (metaEl) {
                metaEl.innerHTML = `
                    <span class="age-badge is-static ${getAgeBadgeClass(age)}">${e(age)}</span>
                    ${movie.is_hot ? '<span class="hot-badge is-static" title="Phim có doanh thu cao nhất">HOT</span>' : ''}
                    <span>${e(movie.genre)}</span>
                    <span>·</span>
                    <span>${Number(movie.duration_minutes)} phút</span>
                    ${movie.director ? `<span>·</span><span>Đạo diễn: ${e(movie.director)}</span>` : ''}
                `;
            }
            if (descEl) {
                descEl.textContent = movie.description || '';
            }
            if (bookBtn) bookBtn.href = `movie.html?id=${Number(movie.id)}#movieShowtimesSection`;
            if (detailBtn) detailBtn.href = `movie.html?id=${Number(movie.id)}`;
            if (counterEl) counterEl.textContent = `${pad2(idx + 1)} / ${pad2(slides.length)}`;
            renderDots();
        }

        function goTo(step) {
            activeIdx = (activeIdx + step + slides.length) % slides.length;
            renderSlide(activeIdx);
            restartAutoplay();
        }

        function restartAutoplay() {
            if (timerId !== null) {
                clearInterval(timerId);
                timerId = null;
            }
            if (slides.length <= 1 || document.hidden) return;
            timerId = setInterval(() => {
                activeIdx = (activeIdx + 1) % slides.length;
                renderSlide(activeIdx);
            }, 5000);
        }

        if (prevBtn) prevBtn.addEventListener('click', () => goTo(-1));
        if (nextBtn) nextBtn.addEventListener('click', () => goTo(1));
        if (nextPosterBtn) nextPosterBtn.addEventListener('click', () => goTo(1));
        document.addEventListener('visibilitychange', restartAutoplay);

        renderSlide(0);
        restartAutoplay();
    }

    let homeScheduleSeq = 0;

    async function loadHomeScheduleByDate(dateStr) {
        const reqSeq = ++homeScheduleSeq;
        const homeDateTabs = document.getElementById('homeDateTabs');
        const homeScheduleContainer = document.getElementById('homeScheduleContainer');

        homeScheduleContainer.innerHTML = CineGoAPI.renderLoadingState('Đang tải lịch chiếu theo ngày...');

        const query = dateStr ? `showtimes.php?date=${encodeURIComponent(dateStr)}` : 'showtimes.php';
        const res = await CineGoAPI.request(query);
        if (reqSeq !== homeScheduleSeq) return;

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
                <span class="date-tab-day">${e(normalizeDayLabel(tab.day_label))}</span>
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

        const allGroups = Array.from(groupedByMovie.values());
        const INITIAL_VISIBLE = 4;
        let isExpanded = false;

        const renderScheduleList = () => {
            const visibleGroups = isExpanded ? allGroups : allGroups.slice(0, INITIAL_VISIBLE);
            let html = '';
            visibleGroups.forEach((group) => {
                const slotsHtml = group.items.map((st) => renderShowtimeSlotHtml(st, false)).join('');
                const movieMeta = homeMoviesById.get(Number(group.movie_id)) || null;
                const directorText = movieMeta && movieMeta.director ? movieMeta.director : 'Đang cập nhật';
                const castText = movieMeta && movieMeta.cast_members ? movieMeta.cast_members : 'Đang cập nhật';
                const allShowtimesHref = `movie.html?id=${Number(group.movie_id)}#movieShowtimesSection`;
                const directorFullTitle = `Đạo diễn: ${directorText}`;
                const castFullTitle = `Diễn viên: ${castText}`;

                html += `
                    <div class="movie-schedule-group">
                        <div class="schedule-movie-info">
                            <a href="movie.html?id=${Number(group.movie_id)}" class="schedule-poster-link">
                                <img
                                    src="${e(CineGoAPI.resolvePosterUrl(group.poster_url))}"
                                    alt="${e(group.movie_title)}"
                                    class="movie-schedule-thumb"
                                    loading="lazy"
                                    onerror="this.onerror=null;this.src='assets/img/no-poster.png';"
                                >
                            </a>
                            <div class="schedule-movie-head">
                                <a href="movie.html?id=${Number(group.movie_id)}" class="schedule-title-link">
                                    <h3 class="schedule-movie-title">${e(group.movie_title)}</h3>
                                </a>
                                <p class="schedule-movie-meta">
                                    ${e(group.movie_genre)} • ${Number(group.duration_minutes)} phút
                                </p>
                                <p class="schedule-age-short" title="${e(ageRatingHint(group.age_rating))}">
                                    <span class="age-badge is-static is-inline age-${e(group.age_rating)}">${e(group.age_rating)}</span>
                                    <span class="schedule-age-text">${e(ageRatingShortLine(group.age_rating))}</span>
                                </p>
                                <div class="schedule-credits-block">
                                    <p class="schedule-credit-row" data-raw="${e(directorText)}" title="${e(directorFullTitle)}">
                                        <span class="schedule-credit-label">Đạo diễn:</span> <span class="schedule-credit-val is-strong">${e(directorText)}</span>
                                    </p>
                                    <p class="schedule-credit-row" data-raw="${e(castText)}" title="${e(castFullTitle)}">
                                        <span class="schedule-credit-label">Diễn viên:</span> <span class="schedule-credit-val">${e(castText)}</span>
                                    </p>
                                </div>
                            </div>
                        </div>

                        <div class="showtime-slots-grid">
                            ${slotsHtml}
                        </div>

                        <div class="schedule-mobile-credits">
                            <p class="schedule-credit-row" data-raw="${e(directorText)}" title="${e(directorFullTitle)}">
                                <span class="schedule-credit-label">Đạo diễn:</span> <span class="schedule-credit-val is-strong">${e(directorText)}</span>
                            </p>
                            <p class="schedule-credit-row" data-raw="${e(castText)}" title="${e(castFullTitle)}">
                                <span class="schedule-credit-label">Diễn viên:</span> <span class="schedule-credit-val">${e(castText)}</span>
                            </p>
                        </div>

                        <a
                            href="${allShowtimesHref}"
                            class="schedule-all-link"
                            aria-label="Xem tất cả suất của phim ${e(group.movie_title)}"
                        >
                            <span>Xem tất cả suất</span>
                            <span aria-hidden="true">→</span>
                        </a>
                    </div>
                `;
            });

            if (allGroups.length > INITIAL_VISIBLE) {
                const remaining = allGroups.length - INITIAL_VISIBLE;
                html += `
                    <div class="schedule-expand-wrap">
                        <button type="button" class="btn btn-outline" id="btnToggleHomeSchedule">
                            ${isExpanded ? 'Thu gọn lịch chiếu' : `Xem thêm ${remaining} phim có suất chiếu`}
                        </button>
                    </div>
                `;
            }

            homeScheduleContainer.innerHTML = html;
            const toggleBtn = document.getElementById('btnToggleHomeSchedule');
            if (toggleBtn) {
                toggleBtn.addEventListener('click', () => {
                    isExpanded = !isExpanded;
                    renderScheduleList();
                });
            }
            fitScheduleCreditRows(homeScheduleContainer);
            requestAnimationFrame(() => fitScheduleCreditRows(homeScheduleContainer));
        };

        renderScheduleList();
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
        const paginationEl = document.getElementById('moviesPagination');

        const MOVIES_PER_PAGE = 8;
        let currentPage = 1;
        let activeRequestSeq = 0;

        const urlParams = new URLSearchParams(window.location.search);
        const paramStatus = urlParams.get('status');
        if (paramStatus && Array.from(filterStatus.options).some((opt) => opt.value === paramStatus)) {
            filterStatus.value = paramStatus;
        }
        if (urlParams.get('q')) {
            filterKeyword.value = urlParams.get('q');
        }
        const paramAge = urlParams.get('age_rating');
        if (paramAge && Array.from(filterAgeRating.options).some((opt) => opt.value === paramAge)) {
            filterAgeRating.value = paramAge;
        }
        const initialPage = Number(urlParams.get('page') || 1);
        if (Number.isInteger(initialPage) && initialPage > 0) {
            currentPage = initialPage;
        }

        function syncFilterUrl() {
            const nextParams = new URLSearchParams();
            const kw = filterKeyword.value.trim();
            if (kw) nextParams.set('q', kw);
            if (filterStatus.value && filterStatus.value !== 'all') nextParams.set('status', filterStatus.value);
            if (filterAgeRating.value) nextParams.set('age_rating', filterAgeRating.value);
            if (currentPage > 1) nextParams.set('page', String(currentPage));

            const qs = nextParams.toString();
            const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
            window.history.replaceState(null, '', nextUrl);
        }

        function renderPagination(pagination) {
            if (!paginationEl) return;
            const totalPages = Number((pagination && pagination.total_pages) || 1);
            const page = Number((pagination && pagination.page) || 1);

            if (totalPages <= 1) {
                paginationEl.innerHTML = '';
                return;
            }

            let html = `
                <button type="button" class="btn btn-outline btn-sm pagination-btn" data-page="${page - 1}" ${page <= 1 ? 'disabled' : ''}>
                    ← Trang trước
                </button>
                <div class="pagination-pages">
            `;

            for (let p = 1; p <= totalPages; p++) {
                html += `
                    <button
                        type="button"
                        class="btn btn-sm pagination-page-btn ${p === page ? 'btn-primary is-active' : 'btn-outline'}"
                        data-page="${p}"
                        aria-current="${p === page ? 'page' : 'false'}"
                    >${p}</button>
                `;
            }

            html += `
                </div>
                <button type="button" class="btn btn-outline btn-sm pagination-btn" data-page="${page + 1}" ${page >= totalPages ? 'disabled' : ''}>
                    Trang sau →
                </button>
            `;

            paginationEl.innerHTML = html;
            paginationEl.querySelectorAll('button[data-page]').forEach((btn) => {
                btn.addEventListener('click', () => {
                    const nextPage = Number(btn.getAttribute('data-page'));
                    if (!nextPage || nextPage === currentPage || nextPage < 1 || nextPage > totalPages) return;
                    currentPage = nextPage;
                    fetchAndRenderMovies(true);
                });
            });
        }

        async function fetchAndRenderMovies(scrollToTop = false) {
            const reqSeq = ++activeRequestSeq;
            const allMoviesGrid = document.getElementById('allMoviesGrid');
            const moviesCountBadge = document.getElementById('moviesCountBadge');
            allMoviesGrid.innerHTML = CineGoAPI.renderLoadingState('Đang tìm kiếm danh sách phim...', true);

            syncFilterUrl();

            const params = new URLSearchParams({
                action: 'list',
                status: filterStatus.value,
                q: filterKeyword.value.trim(),
                age_rating: filterAgeRating.value,
                page: String(currentPage),
                limit: String(MOVIES_PER_PAGE)
            });

            const res = await CineGoAPI.request(`movies.php?${params.toString()}`);
            if (reqSeq !== activeRequestSeq) {
                return;
            }
            if (!res.success) {
                moviesCountBadge.textContent = 'Tạm gián đoạn';
                if (paginationEl) paginationEl.innerHTML = '';
                allMoviesGrid.innerHTML = CineGoAPI.renderErrorState(res.message, 'Thử tải lại trang', true);
                return;
            }

            const movies = res.data.movies || [];
            const pagination = res.data.pagination || { page: 1, total: movies.length, total_pages: 1 };
            currentPage = Number(pagination.page || 1);
            syncFilterUrl();
            const totalMovies = Number(pagination.total ?? res.data.total ?? movies.length);

            moviesCountBadge.textContent = pagination.total_pages > 1
                ? `${totalMovies} bộ phim • Trang ${currentPage}/${pagination.total_pages}`
                : `${totalMovies} bộ phim`;

            if (movies.length === 0) {
                if (paginationEl) paginationEl.innerHTML = '';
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
            renderPagination(pagination);

            if (scrollToTop) {
                allMoviesGrid.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }
        }

        filterForm.addEventListener('submit', (ev) => {
            ev.preventDefault();
            currentPage = 1;
            fetchAndRenderMovies();
        });

        filterStatus.addEventListener('change', () => {
            currentPage = 1;
            fetchAndRenderMovies();
        });
        filterAgeRating.addEventListener('change', () => {
            currentPage = 1;
            fetchAndRenderMovies();
        });

        btnReset.addEventListener('click', () => {
            filterKeyword.value = '';
            filterStatus.value = 'all';
            filterAgeRating.value = '';
            currentPage = 1;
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
            ? `<a href="${e(String(movie.trailer_url).trim())}" target="_blank" rel="noopener noreferrer" class="btn btn-outline">Xem trailer</a>`
            : '';

        const detailPosterSrc = CineGoAPI.resolvePosterUrl(movie.poster_url);
        detailContainer.innerHTML = `
            <div class="movie-detail-stage">
                <img
                    src="${e(detailPosterSrc)}"
                    alt=""
                    aria-hidden="true"
                    class="movie-detail-backdrop-img"
                    onerror="this.onerror=null;this.src='assets/img/no-poster.png';"
                >
                <div class="movie-detail-card">
                    <div class="movie-detail-poster-frame">
                        <img
                            src="${e(detailPosterSrc)}"
                            alt="${e(movie.title)}"
                            class="movie-poster"
                            onerror="this.onerror=null;this.src='assets/img/no-poster.png';"
                        >
                    </div>
                    <div>
                        <div class="movie-badges-row">
                            <span class="age-badge is-static age-${e(movie.age_rating)}">Độ tuổi ${e(movie.age_rating)}</span>
                            ${movie.is_hot ? '<span class="hot-badge is-static" title="Phim có doanh thu cao nhất">HOT</span>' : ''}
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

        if (window.location.hash === '#movieShowtimesSection') {
            requestAnimationFrame(() => CineGoAPI.scrollToSection('movieShowtimesSection', false));
        }

        const initialDate = availableDates.length > 0 ? availableDates[0].show_date : '';
        await loadMovieDetailShowtimes(movieId, initialDate);

        if (window.location.hash === '#movieShowtimesSection') {
            requestAnimationFrame(() => CineGoAPI.scrollToSection('movieShowtimesSection', false));
        }
    }

    let detailScheduleSeq = 0;

    async function loadMovieDetailShowtimes(movieId, dateStr) {
        const reqSeq = ++detailScheduleSeq;
        const detailDateTabs = document.getElementById('detailDateTabs');
        const detailShowtimesContainer = document.getElementById('detailShowtimesContainer');

        detailShowtimesContainer.innerHTML = CineGoAPI.renderLoadingState('Đang tải suất chiếu...');

        const queryDate = dateStr || '';
        const endpoint = `showtimes.php?movie_id=${movieId}${queryDate ? `&date=${encodeURIComponent(queryDate)}` : ''}`;
        const res = await CineGoAPI.request(endpoint);
        if (reqSeq !== detailScheduleSeq) return;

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
                <span class="date-tab-day">${e(normalizeDayLabel(tab.day_label))}</span>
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

        const isSelectedInTabs = dateTabs.some((tab) => tab.date === selectedDate);
        detailShowtimesContainer.innerHTML = `
            <div class="showtime-slots-grid">
                ${showtimes.map((st) => renderShowtimeSlotHtml(st, selectedDate === 'all' || !isSelectedInTabs)).join('')}
            </div>
        `;
    }
});
