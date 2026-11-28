/**
 * ============================================================================
 * TÊN FILE: public/assets/js/api.js
 * MỤC ĐÍCH: Cung cấp các hàm tiện ích dùng chung ở phía Client (JavaScript):
 *           - Gọi Fetch API tự động kèm CSRF Token và Cookie phiên làm việc.
 *           - Lưu trữ trạng thái người dùng hiện tại (currentUser).
 *           - Hàm escapeHtml() chống lỗ hổng XSS khi đưa dữ liệu động ra HTML.
 *           - Tự động cập nhật thanh điều hướng (Navbar) tinh gọn, không lặp mục.
 * ============================================================================
 */

const CineGoAPI = (() => {
    let csrfToken = '';
    let currentUser = null;
    let resolvedBaseUrl = null;

    function getCandidateBaseUrls() {
        if (resolvedBaseUrl) {
            return [resolvedBaseUrl];
        }
        if (window.location.protocol !== 'file:') {
            return ['../api', 'api'];
        }
        return [
            'http://localhost:8080/cinego/api',
            'http://localhost/cinego/api',
            'http://localhost:8000/api',
            'http://127.0.0.1:8000/api'
        ];
    }

    function escapeHtml(unsafeText) {
        if (unsafeText === null || unsafeText === undefined) {
            return '';
        }
        return String(unsafeText)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    }

    /**
     * Định dạng chuỗi ngày YYYY-MM-DD (hoặc YYYY-MM-DD HH:MM:SS) sang chuẩn tiếng Việt DD/MM/YYYY.
     * Nếu chuỗi đầu vào đã ở dạng DD/MM/YYYY thì giữ nguyên.
     */
    function formatDateVi(dateStr) {
        if (!dateStr) return '';
        const raw = String(dateStr).trim();
        if (/^\d{2}\/\d{2}\/\d{4}$/.test(raw)) {
            return raw;
        }
        const datePart = raw.split(/[T\s]/)[0];
        const m = datePart.match(/^(\d{4})-(\d{2})-(\d{2})$/);
        if (m) {
            return `${m[3]}/${m[2]}/${m[1]}`;
        }
        return raw;
    }

    /**
     * Định dạng chuỗi ngày giờ (YYYY-MM-DD HH:MM[:SS] hoặc DD/MM/YYYY HH:MM) sang DD/MM/YYYY HH:MM.
     */
    function formatDateTimeVi(dateTimeStr) {
        if (!dateTimeStr) return '';
        const raw = String(dateTimeStr).trim();
        const isoMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}:\d{2})/);
        if (isoMatch) {
            return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]} ${isoMatch[4]}`;
        }
        const vnReverseMatch = raw.match(/^(\d{2}:\d{2})\s+(\d{2}\/\d{2}\/\d{4})$/);
        if (vnReverseMatch) {
            return `${vnReverseMatch[2]} ${vnReverseMatch[1]}`;
        }
        return raw;
    }

    async function request(endpoint, options = {}) {
        const method = (options.method || 'GET').toUpperCase();

        if (method !== 'GET' && !csrfToken && !options._isCsrfRetry) {
            try {
                const initRes = await request('auth.php?action=me', { method: 'GET', _isCsrfRetry: true });
                if (initRes.data && initRes.data.csrf_token) {
                    csrfToken = initRes.data.csrf_token;
                }
            } catch (_) { }
        }

        const candidateBases = getCandidateBaseUrls();
        const headers = { 'Accept': 'application/json' };

        if (csrfToken) {
            headers['X-CSRF-Token'] = csrfToken;
        }

        const baseFetchConfig = { method, headers };

        if (options.body && method !== 'GET') {
            if (options.body instanceof FormData) {
                if (csrfToken && !options.body.has('csrf_token')) {
                    options.body.append('csrf_token', csrfToken);
                }
                baseFetchConfig.body = options.body;
            } else {
                headers['Content-Type'] = 'application/json; charset=utf-8';
                baseFetchConfig.body = JSON.stringify({
                    ...options.body,
                    csrf_token: csrfToken
                });
            }
        }

        let lastError = null;
        let wasTimedOut = false;
        const timeoutMs = Number(options.timeoutMs || 8000);

        for (const baseUrl of candidateBases) {
            const url = `${baseUrl}/${endpoint}`;
            const isAbsolute = baseUrl.startsWith('http://') || baseUrl.startsWith('https://');
            const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
            const timerId = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

            const fetchConfig = {
                ...baseFetchConfig,
                credentials: isAbsolute ? 'include' : 'same-origin',
                ...(controller ? { signal: controller.signal } : {})
            };

            try {
                const response = await fetch(url, fetchConfig);
                if (timerId) clearTimeout(timerId);

                if (response.status === 404 && !resolvedBaseUrl) {
                    continue;
                }

                const result = await response.json();

                if (result && typeof result === 'object' && ('success' in result)) {
                    resolvedBaseUrl = baseUrl;

                    if (result.data && result.data.csrf_token) {
                        csrfToken = result.data.csrf_token;
                    }

                    if (response.status === 403 && result.data && result.data.code === 'CSRF_INVALID' && !options._isCsrfRetry) {
                        const refreshRes = await request('auth.php?action=me', { method: 'GET', _isCsrfRetry: true });
                        if (refreshRes.data && refreshRes.data.csrf_token) {
                            csrfToken = refreshRes.data.csrf_token;
                            return await request(endpoint, { ...options, _isCsrfRetry: true });
                        }
                    }

                    return {
                        ok: response.ok,
                        status: response.status,
                        success: Boolean(result.success),
                        message: result.message || '',
                        data: result.data || {}
                    };
                }
            } catch (err) {
                if (timerId) clearTimeout(timerId);
                if (err && err.name === 'AbortError') {
                    wasTimedOut = true;
                    lastError = err;
                    break;
                }
                lastError = err;
            }
        }

        console.error('Lỗi kết nối API:', lastError);
        return {
            ok: false,
            status: 0,
            success: false,
            isNetworkError: true,
            isTimeout: wasTimedOut,
            message: wasTimedOut
                ? 'Máy chủ phản hồi quá thời gian chờ (timeout). Bạn hãy kiểm tra kết nối hoặc bấm Thử tải lại.'
                : 'Chưa thể kết nối tới máy chủ CineGo lúc này. Bạn hãy kiểm tra lại dịch vụ PHP/MySQL trên XAMPP rồi bấm Thử tải lại.',
            data: {}
        };
    }

    function renderLoadingState(label = 'Đang tải dữ liệu...', isFullGrid = false) {
        return `
            <div class="empty-state state-card state-loading ${isFullGrid ? 'empty-state-full' : ''}" role="status" aria-live="polite">
                <span class="loading-spinner" aria-hidden="true"></span>
                <div class="state-card-title">${escapeHtml(label)}</div>
            </div>
        `;
    }

    function renderEmptyState(title, desc = '', actionHtml = '', isFullGrid = false) {
        return `
            <div class="empty-state state-card state-empty ${isFullGrid ? 'empty-state-full' : ''}">
                <div class="state-card-icon" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
                        <rect x="3" y="4" width="18" height="16" rx="2"></rect>
                        <line x1="3" y1="10" x2="21" y2="10"></line>
                    </svg>
                </div>
                <div class="state-card-title">${escapeHtml(title)}</div>
                ${desc ? `<p class="state-card-desc">${desc}</p>` : ''}
                ${actionHtml ? `<div class="empty-state-actions">${actionHtml}</div>` : ''}
            </div>
        `;
    }

    function renderErrorState(message, retryButtonLabel = 'Thử tải lại trang', isFullGrid = false) {
        const msg = message || 'Không thể tải dữ liệu lúc này. Mời bạn thử tải lại trang.';
        return `
            <div class="empty-state state-card state-error ${isFullGrid ? 'empty-state-full' : ''}" role="alert">
                <div class="state-card-icon is-danger" aria-hidden="true">
                    <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                        <circle cx="12" cy="12" r="10"></circle>
                        <line x1="12" y1="8" x2="12" y2="12"></line>
                        <line x1="12" y1="16" x2="12.01" y2="16"></line>
                    </svg>
                </div>
                <div class="state-card-title">Không tải được dữ liệu</div>
                <p class="state-card-desc">${escapeHtml(msg)}</p>
                ${retryButtonLabel ? `
                    <div class="empty-state-actions">
                        <button type="button" class="btn btn-outline btn-sm" onclick="window.location.reload()">
                            ${escapeHtml(retryButtonLabel)}
                        </button>
                    </div>
                ` : ''}
            </div>
        `;
    }

    function detectActiveNavKey() {
        const bodyPage = document.body.getAttribute('data-page') || '';
        const fileName = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
        if (bodyPage === 'home' || fileName === 'index.html' || fileName === '') {
            return window.location.hash === '#scheduleSection' ? 'schedule' : 'home';
        }
        if (bodyPage === 'movies' || bodyPage === 'movie-detail' || fileName === 'movies.html' || fileName === 'movie.html') {
            return 'movies';
        }
        if (bodyPage === 'booking' || fileName === 'booking.html') {
            return 'schedule';
        }
        if (bodyPage === 'my-tickets' || bodyPage === 'ticket-result' || fileName === 'my-tickets.html' || fileName === 'ticket-result.html') {
            return 'tickets';
        }
        return '';
    }

    /**
     * Đồng bộ một bộ menu duy nhất cho mọi trang public:
     * Trang chủ | Danh sách phim | Lịch chiếu | Vé của tôi
     */
    function renderUnifiedPublicNav() {
        if (window.location.pathname.includes('/admin/')) return;

        const activeKey = detectActiveNavKey();
        const isHome = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase() === 'index.html';
        const scheduleHref = isHome ? '#scheduleSection' : 'index.html#scheduleSection';

        const navItems = [
            { key: 'home', label: 'Trang chủ', mobileLabel: 'Trang chủ', href: 'index.html', liClass: '', icon: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline>' },
            { key: 'movies', label: 'Danh sách phim', mobileLabel: 'Phim', href: 'movies.html', liClass: '', icon: '<rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"></rect><line x1="7" y1="2" x2="7" y2="22"></line><line x1="17" y1="2" x2="17" y2="22"></line><line x1="2" y1="12" x2="22" y2="12"></line>' },
            { key: 'schedule', label: 'Lịch chiếu', mobileLabel: 'Lịch chiếu', href: scheduleHref, liClass: 'nav-item-schedule', icon: '<rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line>' },
            { key: 'tickets', label: 'Vé của tôi', mobileLabel: 'Vé của tôi', href: 'my-tickets.html', liClass: '', icon: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"></path><path d="M13 5v2"></path><path d="M13 17v2"></path><path d="M13 11v2"></path>' }
        ];

        const topNav = document.querySelector('.site-header .nav-links');
        if (topNav) {
            topNav.innerHTML = navItems.map((item) => `
                <li${item.liClass ? ` class="${item.liClass}"` : ''}>
                    <a href="${item.href}"${item.key === activeKey ? ' class="active" aria-current="page"' : ''}>${item.label}</a>
                </li>
            `).join('');
        }

        const mobileNav = document.querySelector('.mobile-bottom-nav');
        if (mobileNav) {
            mobileNav.innerHTML = navItems.map((item) => `
                <a href="${item.href}" class="mobile-nav-item${item.key === activeKey ? ' active' : ''}"${item.key === activeKey ? ' aria-current="page"' : ''}>
                    <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${item.icon}</svg>
                    <span>${item.mobileLabel}</span>
                </a>
            `).join('');
        }
    }

    /**
     * Đồng bộ chân trang (Footer) thống nhất từ một nguồn duy nhất cho toàn bộ 9 trang public.
     * Tự động tính tiền tố đường dẫn và cập nhật cột "Tài khoản" theo trạng thái đăng nhập (currentUser).
     */
    function syncMobileNavClearance() {
        if (window.location.pathname.includes('/admin/')) return;
        const mobileNav = document.querySelector('.mobile-bottom-nav');
        if (!mobileNav) return;
        const navDisplay = window.getComputedStyle(mobileNav).display;
        if (navDisplay !== 'none' && mobileNav.offsetHeight > 0) {
            document.documentElement.style.setProperty('--mobile-nav-height', `${mobileNav.offsetHeight}px`);
        } else {
            document.documentElement.style.removeProperty('--mobile-nav-height');
        }
    }

    function renderUnifiedPublicFooter() {
        if (window.location.pathname.includes('/admin/')) return;

        const footerEl = document.querySelector('footer.site-footer');
        if (!footerEl) return;

        footerEl.classList.add('site-footer-public');

        const isInsideAdmin = window.location.pathname.includes('/admin/');
        const publicPrefix = isInsideAdmin ? (window.CINEGO_PUBLIC_ROOT || '../public/') : '';
        const adminPrefix = isInsideAdmin ? '' : (window.location.pathname.includes('/public/') ? '../admin/' : 'admin/');

        const activeKey = detectActiveNavKey();
        const fileName = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
        const bodyPage = document.body.getAttribute('data-page') || '';
        const isProfilePage = bodyPage === 'profile' || fileName === 'profile.html';
        const isLoginPage = bodyPage === 'login' || fileName === 'login.html';
        const isRegisterTab = isLoginPage && new URLSearchParams(window.location.search).get('tab') === 'register';
        const isLabPage = bodyPage === 'concurrency-lab' || fileName === 'concurrency-test.html';

        const exploreLinks = [
            { label: 'Trang chủ', href: `${publicPrefix}index.html`, active: activeKey === 'home' },
            { label: 'Danh sách phim', href: `${publicPrefix}movies.html`, active: activeKey === 'movies' },
            { label: 'Lịch chiếu', href: `${publicPrefix}index.html#scheduleSection`, active: activeKey === 'schedule' },
            { label: 'Vé của tôi', href: `${publicPrefix}my-tickets.html`, active: activeKey === 'tickets' }
        ];

        const accountLinks = [
            { label: 'Hồ sơ cá nhân', href: `${publicPrefix}profile.html`, active: isProfilePage },
            { label: 'Vé của tôi', href: `${publicPrefix}my-tickets.html`, active: activeKey === 'tickets' }
        ];

        if (!currentUser) {
            accountLinks.push(
                { label: 'Đăng nhập', href: `${publicPrefix}login.html`, active: isLoginPage && !isRegisterTab },
                { label: 'Đăng ký', href: `${publicPrefix}login.html?tab=register`, active: isLoginPage && isRegisterTab }
            );
        } else if (currentUser.role === 'admin') {
            accountLinks.push(
                { label: 'Quản trị', href: `${adminPrefix}index.html`, active: false }
            );
        }

        const renderLinkItems = (items) => items.map((item) => `
            <li>
                <a href="${item.href}" class="footer-link${item.active ? ' is-current' : ''}"${item.active ? ' aria-current="page"' : ''}>${escapeHtml(item.label)}</a>
            </li>
        `).join('');

        footerEl.innerHTML = `
            <div class="container footer-container">
                <div class="footer-grid">
                    <div class="footer-col footer-col-brand">
                        <a href="${publicPrefix}index.html" class="brand-logo footer-brand-logo">
                            <span class="logo-badge">CineGo</span>
                            <span>Cinema</span>
                            <span class="city-tag footer-nowrap">Đà\u00A0Nẵng</span>
                        </a>
                        <p class="footer-brand-desc">
                            Hệ thống đặt vé xem phim trực\u00A0tuyến, chọn ghế trực\u00A0tiếp, giữ chỗ <span class="footer-nowrap">5\u00A0phút.</span>
                        </p>
                        <p class="footer-brand-meta">
                            Rạp chiếu phim CineGo <span class="footer-nowrap">Đà\u00A0Nẵng\u00A0•</span> <span class="footer-nowrap">3\u00A0phòng chiếu\u00A0•</span> <span class="footer-nowrap">144\u00A0ghế</span>
                        </p>
                        <p class="footer-brand-addr">
                            123 Đường Bạch\u00A0Đằng, Hải\u00A0Châu, <span class="footer-nowrap">Đà\u00A0Nẵng</span> <span class="footer-nowrap">(địa chỉ giả\u00A0định)</span>
                        </p>
                    </div>

                    <nav class="footer-col" aria-label="Khám phá">
                        <h2 class="footer-heading">Khám phá</h2>
                        <ul class="footer-links">
                            ${renderLinkItems(exploreLinks)}
                        </ul>
                    </nav>

                    <nav class="footer-col" aria-label="Tài khoản">
                        <h2 class="footer-heading">Tài khoản</h2>
                        <ul class="footer-links">
                            ${renderLinkItems(accountLinks)}
                        </ul>
                    </nav>

                    <div class="footer-col footer-col-project">
                        <h2 class="footer-heading">Dự án đồ án</h2>
                        <div class="footer-lab-group">
                            <a href="${publicPrefix}concurrency-test.html" class="footer-link footer-lab-link${isLabPage ? ' is-current' : ''}"${isLabPage ? ' aria-current="page"' : ''}>
                                <span>Kiểm thử đặt trùng ghế</span>
                                <span class="footer-lab-arrow" aria-hidden="true">→</span>
                            </a>
                            <p class="footer-lab-desc">Chứng minh 1 ghế chỉ giữ được cho <span class="footer-nowrap">1\u00A0người</span></p>
                        </div>
                        <p class="footer-tech-stack">Công nghệ: HTML/CSS/JS\u00A0thuần, <span class="footer-nowrap">PHP,\u00A0MySQL</span></p>
                    </div>
                </div>

                <div class="footer-bottom">
                    <p class="footer-copyright">© 2026 CineGo <span class="footer-nowrap">Đà\u00A0Nẵng</span></p>
                    <p class="footer-disclaimer">Dữ liệu phim, lịch chiếu, địa chỉ rạp và thanh toán chỉ là mô phỏng phục vụ <span class="footer-nowrap">học\u00A0tập.</span></p>
                </div>
            </div>
        `;

        syncMobileNavClearance();
    }

    function initUnifiedChrome() {
        renderUnifiedPublicNav();
        renderUnifiedPublicFooter();
    }

    if (document.querySelector('.site-header') || document.querySelector('footer.site-footer')) {
        initUnifiedChrome();
    }
    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', initUnifiedChrome);
    }
    window.addEventListener('hashchange', initUnifiedChrome);
    window.addEventListener('resize', syncMobileNavClearance, { passive: true });

    async function syncSession() {
        initUnifiedChrome();
        const res = await request('auth.php?action=me', { method: 'GET' });
        if (res.success) {
            currentUser = res.data.user || null;
            csrfToken = res.data.csrf_token || '';
        }
        renderNavbarAuth();
        renderUnifiedPublicFooter();
        return currentUser;
    }

    function renderNavbarAuth() {
        const navAuthArea = document.getElementById('navAuthArea');
        if (!navAuthArea) return;

        const isInsideAdmin = window.location.pathname.includes('/admin/');
        const publicPrefix = isInsideAdmin ? (window.CINEGO_PUBLIC_ROOT || '../public/') : '';
        const adminPrefix = isInsideAdmin ? '' : (window.location.pathname.includes('/public/') ? '../admin/' : 'admin/');

        if (!currentUser) {
            navAuthArea.innerHTML = `
                <a href="${publicPrefix}login.html" class="btn btn-outline btn-sm">Đăng nhập</a>
                <a href="${publicPrefix}login.html?tab=register" class="btn btn-primary btn-sm">Đăng ký</a>
            `;
            return;
        }

        const isAdmin = currentUser.role === 'admin';
        const roleLabel = isAdmin ? 'Quản trị' : 'Thành viên';
        const roleClass = isAdmin ? 'role-badge admin' : 'role-badge';

        const adminLinkHtml = (isAdmin && !isInsideAdmin)
            ? `<a href="${adminPrefix}index.html" class="btn btn-outline btn-sm nav-admin-btn" aria-label="Trang Quản trị" title="Trang Quản trị">
                   <svg class="inline-svg-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"></path></svg>
                   <span>Quản trị</span>
               </a>`
            : '';

        const fileName = (window.location.pathname.split('/').pop() || '').toLowerCase();
        const isProfilePage = document.body.getAttribute('data-page') === 'profile' || fileName === 'profile.html';

        navAuthArea.innerHTML = `
            ${adminLinkHtml}
            <a
                href="${publicPrefix}profile.html"
                class="user-pill user-pill-link ${isProfilePage ? 'active' : ''}"
                title="Mở hồ sơ cá nhân — ${escapeHtml(currentUser.full_name)} (${escapeHtml(currentUser.email || '')})"
                aria-label="Mở hồ sơ cá nhân của ${escapeHtml(currentUser.full_name)}"
            >
                <svg class="inline-svg-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                    <circle cx="12" cy="7" r="4"></circle>
                </svg>
                <span class="user-pill-name">${escapeHtml(currentUser.full_name)}</span>
                <span class="${roleClass}">${roleLabel}</span>
            </a>
            <button type="button" id="btnNavbarLogout" class="btn btn-danger btn-sm">Đăng xuất</button>
        `;

        const btnLogout = document.getElementById('btnNavbarLogout');
        if (btnLogout) {
            btnLogout.addEventListener('click', async () => {
                if (btnLogout.disabled) return;
                btnLogout.disabled = true;
                btnLogout.classList.add('is-loading');

                // Nếu người dùng đang đứng ở trang chọn ghế, tự động nhả ghế đang giữ trước khi đăng xuất
                if (document.body.getAttribute('data-page') === 'booking') {
                    const stId = Number(new URLSearchParams(window.location.search).get('showtime_id') || 0);
                    if (stId > 0) {
                        try {
                            await request('seats.php?action=release_all', { method: 'POST', body: { showtime_id: stId } });
                        } catch (_) { }
                    }
                }

                const res = await request('auth.php?action=logout', { method: 'POST', body: {} });
                if (res.success) {
                    currentUser = null;
                    window.location.href = `${publicPrefix}login.html?logged_out=1`;
                } else {
                    btnLogout.disabled = false;
                    btnLogout.classList.remove('is-loading');
                }
            });
        }
    }

    return {
        request,
        syncSession,
        escapeHtml,
        formatDateVi,
        formatDateTimeVi,
        renderLoadingState,
        renderEmptyState,
        renderErrorState,
        getUser: () => currentUser,
        getCsrfToken: () => csrfToken,
        setCsrfToken: (token) => { csrfToken = token; }
    };
})();
