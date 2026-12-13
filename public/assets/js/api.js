// public/assets/js/api.js

const CineGoAPI = (() => {
    let csrfToken = '';
    let currentUser = null;
    let resolvedBaseUrl = null;

    function getCandidateBaseUrls() {
        if (resolvedBaseUrl) {
            return [resolvedBaseUrl];
        }
        return ['../api'];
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
                if (csrfToken) {
                    options.body.set('csrf_token', csrfToken);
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

                if (response.status === 404 && !resolvedBaseUrl && candidateBases.length > 1) {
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

    /**
     * Chuẩn hóa đường dẫn ảnh áp phích phim (dùng chung cho cả public/ và admin/).
     * Nếu rỗng hoặc thiếu thì trả về ngay ảnh dự phòng cục bộ assets/img/no-poster.png.
     */
    function resolvePosterUrl(posterUrl, prefix = '') {
        const fallback = `${prefix}assets/img/no-poster.png`;
        if (posterUrl === null || posterUrl === undefined) return fallback;
        const raw = String(posterUrl).trim();
        if (!raw) return fallback;
        if (/^https?:\/\//i.test(raw) || raw.startsWith('data:')) {
            return raw;
        }
        const normalized = raw
            .replace(/^\/+/, '')
            .replace(/^assets\/images\/posters\//i, 'assets/img/posters/');
        return `${prefix}${normalized}`;
    }

    /**
     * Hộp thoại xác nhận dùng chung (thay thế hoàn toàn window.confirm trên public/ và admin/):
     * - Có role="dialog", aria-modal="true", bẫy tiêu điểm (focus trap), đóng bằng phím Esc,
     *   và trả lại focus về đúng nút đã kích hoạt sau khi đóng.
     */
    let activeConfirmResolver = null;
    function confirmModal(options = {}) {
        const {
            title = 'Xác nhận thao tác',
            message = '',
            descriptionHtml = '',
            confirmLabel = 'Xác nhận',
            cancelLabel = 'Hủy',
            variant = 'danger',
            triggerEl = null
        } = options;

        if (activeConfirmResolver) {
            activeConfirmResolver(false);
            activeConfirmResolver = null;
        }

        const returnFocusEl = (triggerEl instanceof HTMLElement)
            ? triggerEl
            : (document.activeElement instanceof HTMLElement ? document.activeElement : null);

        let overlay = document.getElementById('cgSharedConfirmOverlay');
        if (!overlay) {
            overlay = document.createElement('div');
            overlay.id = 'cgSharedConfirmOverlay';
            overlay.className = 'modal-overlay cg-confirm-overlay';
            overlay.setAttribute('role', 'dialog');
            overlay.setAttribute('aria-modal', 'true');
            overlay.setAttribute('aria-labelledby', 'cgConfirmModalTitle');
            overlay.setAttribute('aria-describedby', 'cgConfirmModalDesc');
            document.body.appendChild(overlay);
        }

        const bodyContentHtml = descriptionHtml
            ? descriptionHtml
            : `<p class="cg-confirm-text">${escapeHtml(message).replace(/\n/g, '<br>')}</p>`;

        const confirmBtnClass = variant === 'danger' ? 'btn btn-danger cg-confirm-danger-btn' : 'btn btn-primary';

        overlay.innerHTML = `
            <div class="modal-dialog cg-confirm-dialog" role="document">
                <div class="modal-header cg-confirm-header">
                    <div class="cg-confirm-title-wrap">
                        <span class="cg-confirm-icon ${variant === 'danger' ? 'is-danger' : 'is-primary'}" aria-hidden="true">
                            ${variant === 'danger'
                ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"></path><line x1="12" y1="9" x2="12" y2="13"></line><line x1="12" y1="17" x2="12.01" y2="17"></line></svg>'
                : '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"></circle><line x1="12" y1="8" x2="12" y2="12"></line><line x1="12" y1="16" x2="12.01" y2="16"></line></svg>'}
                        </span>
                        <h2 id="cgConfirmModalTitle" class="cg-confirm-title">${escapeHtml(title)}</h2>
                    </div>
                    <button type="button" class="modal-close-btn" id="btnCgConfirmClose" aria-label="Đóng hộp thoại">✕</button>
                </div>
                <div class="modal-body cg-confirm-body" id="cgConfirmModalDesc">
                    ${bodyContentHtml}
                </div>
                <div class="modal-footer cg-confirm-footer">
                    <button type="button" class="btn btn-outline" id="btnCgConfirmCancel">${escapeHtml(cancelLabel)}</button>
                    <button type="button" class="${confirmBtnClass}" id="btnCgConfirmAccept">${escapeHtml(confirmLabel)}</button>
                </div>
            </div>
        `;

        return new Promise((resolve) => {
            activeConfirmResolver = resolve;
            overlay.classList.add('open');
            document.body.classList.add('cg-modal-open');

            const btnCancel = document.getElementById('btnCgConfirmCancel');
            const btnAccept = document.getElementById('btnCgConfirmAccept');
            const btnClose = document.getElementById('btnCgConfirmClose');

            const getFocusable = () => Array.from(
                overlay.querySelectorAll('button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')
            );

            function cleanupAndResolve(result) {
                if (activeConfirmResolver !== resolve) return;
                activeConfirmResolver = null;
                document.removeEventListener('keydown', onKeyDown, true);
                overlay.classList.remove('open');
                document.body.classList.remove('cg-modal-open');
                if (returnFocusEl && document.contains(returnFocusEl)) {
                    try {
                        returnFocusEl.focus();
                    } catch (_) { }
                }
                resolve(result);
            }

            function onKeyDown(ev) {
                if (!overlay.classList.contains('open')) return;
                if (ev.key === 'Escape') {
                    ev.preventDefault();
                    ev.stopPropagation();
                    cleanupAndResolve(false);
                    return;
                }
                if (ev.key === 'Tab') {
                    const focusables = getFocusable();
                    if (focusables.length === 0) {
                        ev.preventDefault();
                        return;
                    }
                    const first = focusables[0];
                    const last = focusables[focusables.length - 1];
                    const active = document.activeElement;
                    if (ev.shiftKey) {
                        if (active === first || !overlay.contains(active)) {
                            ev.preventDefault();
                            last.focus();
                        }
                    } else {
                        if (active === last || !overlay.contains(active)) {
                            ev.preventDefault();
                            first.focus();
                        }
                    }
                }
            }

            document.addEventListener('keydown', onKeyDown, true);
            btnCancel.addEventListener('click', () => cleanupAndResolve(false));
            btnClose.addEventListener('click', () => cleanupAndResolve(false));
            btnAccept.addEventListener('click', () => cleanupAndResolve(true));
            overlay.onclick = (ev) => {
                if (ev.target === overlay) {
                    cleanupAndResolve(false);
                }
            };

            requestAnimationFrame(() => {
                btnCancel.focus();
            });
        });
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
        if (bodyPage === 'pricing' || fileName === 'pricing.html') {
            return 'pricing';
        }
        if (bodyPage === 'contact' || fileName === 'contact.html') {
            return 'contact';
        }
        if (bodyPage === 'my-tickets' || bodyPage === 'ticket-result' || fileName === 'my-tickets.html' || fileName === 'ticket-result.html') {
            return 'tickets';
        }
        return '';
    }

    function renderUnifiedPublicNav() {
        if (window.location.pathname.includes('/admin/')) return;

        const activeKey = detectActiveNavKey();
        const isHome = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase() === 'index.html';
        const scheduleHref = isHome ? '#scheduleSection' : 'index.html#scheduleSection';

        const navItems = [
            { key: 'movies', label: 'Phim', href: 'movies.html' },
            { key: 'schedule', label: 'Lịch chiếu', href: scheduleHref },
            { key: 'pricing', label: 'Bảng giá', href: 'pricing.html' },
            { key: 'contact', label: 'Liên hệ', href: 'contact.html' },
            { key: 'tickets', label: 'Vé của tôi', href: 'my-tickets.html' }
        ];

        const headerNavbar = document.querySelector('.site-header .navbar');
        if (headerNavbar) {
            let brandEl = headerNavbar.querySelector('.home-brand');
            const oldBrand = headerNavbar.querySelector('.brand-logo');
            if (oldBrand) oldBrand.remove();

            if (!brandEl) {
                brandEl = document.createElement('a');
                brandEl.href = 'index.html';
                brandEl.className = 'home-brand';
                headerNavbar.insertBefore(brandEl, headerNavbar.firstChild);
            }
            brandEl.innerHTML = '<img class="cinego-mark" src="assets/img/cinego-mark.svg" alt=""><span class="home-brand-word">CineGo</span><span class="home-brand-city">Đà Nẵng</span>';

            const oldNavUl = headerNavbar.querySelector(':scope > ul.nav-links');
            if (oldNavUl) oldNavUl.remove();

            let navWrap = headerNavbar.querySelector('nav.public-main-nav');
            if (!navWrap) {
                navWrap = document.createElement('nav');
                navWrap.className = 'public-main-nav';
                navWrap.setAttribute('aria-label', 'Điều hướng chính');
                const authBox = headerNavbar.querySelector('#navAuthArea');
                if (authBox) {
                    headerNavbar.insertBefore(navWrap, authBox);
                } else {
                    headerNavbar.appendChild(navWrap);
                }
            }

            navWrap.innerHTML = `
                <ul class="home-nav-links">
                    ${navItems.map((item) => `
                        <li>
                            <a href="${item.href}"${item.key === activeKey ? ' class="active" aria-current="page"' : ''}>${item.label}</a>
                        </li>
                    `).join('')}
                </ul>
            `;
        }

        const mobileItems = [
            { key: 'home', label: 'Trang chủ', href: 'index.html', icon: '<path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"></path><polyline points="9 22 9 12 15 12 15 22"></polyline>' },
            { key: 'movies', label: 'Phim', href: 'movies.html', icon: '<rect x="2" y="2" width="20" height="20" rx="2.18" ry="2.18"></rect><line x1="7" y1="2" x2="7" y2="22"></line><line x1="17" y1="2" x2="17" y2="22"></line><line x1="2" y1="12" x2="22" y2="12"></line>' },
            { key: 'schedule', label: 'Lịch chiếu', href: scheduleHref, icon: '<rect x="3" y="4" width="18" height="18" rx="2" ry="2"></rect><line x1="16" y1="2" x2="16" y2="6"></line><line x1="8" y1="2" x2="8" y2="6"></line><line x1="3" y1="10" x2="21" y2="10"></line>' },
            { key: 'pricing', label: 'Bảng giá', href: 'pricing.html', icon: '<line x1="12" y1="1" x2="12" y2="23"></line><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path>' },
            { key: 'tickets', label: 'Vé của tôi', href: 'my-tickets.html', icon: '<path d="M2 9a3 3 0 0 1 0 6v2a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-2a3 3 0 0 1 0-6V7a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2Z"></path><path d="M13 5v2"></path><path d="M13 17v2"></path><path d="M13 11v2"></path>' }
        ];

        const mobileNav = document.querySelector('.mobile-bottom-nav');
        if (mobileNav) {
            mobileNav.innerHTML = mobileItems.map((item) => `
                <a href="${item.href}" class="mobile-nav-item${item.key === activeKey ? ' active' : ''}"${item.key === activeKey ? ' aria-current="page"' : ''}>
                    <svg viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${item.icon}</svg>
                    <span>${item.label}</span>
                </a>
            `).join('');
        }
    }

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

        const isHome = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase() === 'index.html';
        const scheduleHref = isHome ? '#scheduleSection' : 'index.html#scheduleSection';

        footerEl.className = 'site-footer home-footer';
        footerEl.innerHTML = `
            <div class="container">
                <div class="home-footer-inner">
                    <div class="home-footer-col">
                        <div class="home-footer-brand">
                            <img class="cinego-mark" src="assets/img/cinego-mark.svg" alt="">
                            <strong>CineGo Đà Nẵng</strong>
                        </div>
                        <p class="home-footer-desc">
                            Rạp chiếu phim và hệ thống đặt vé trực tuyến tại Đà Nẵng với 4 phòng chiếu tiêu chuẩn, giữ ghế thời gian thực và vé điện tử tiện lợi.
                        </p>
                    </div>

                    <div class="home-footer-col">
                        <h3 class="home-footer-heading">Liên kết nhanh</h3>
                        <ul class="home-footer-links">
                            <li><a href="movies.html?status=now_showing">Phim đang chiếu</a></li>
                            <li><a href="${scheduleHref}">Lịch chiếu trong tuần</a></li>
                            <li><a href="pricing.html">Bảng giá vé</a></li>
                            <li><a href="my-tickets.html">Vé của tôi</a></li>
                            <li><a href="contact.html">Liên hệ &amp; góp ý</a></li>
                        </ul>
                    </div>

                    <div class="home-footer-col">
                        <h3 class="home-footer-heading">Thông tin liên hệ</h3>
                        <ul class="home-footer-info">
                            <li><strong>Địa chỉ:</strong> 123 Bạch Đằng, Hải Châu, Đà Nẵng</li>
                            <li><strong>Hotline:</strong> <a href="tel:+842360000000">0236 000 0000</a></li>
                            <li><strong>Email:</strong> <a href="mailto:lienhe@cinego.vn">lienhe@cinego.vn</a></li>
                            <li><strong>Giờ mở cửa:</strong> 08:00 – 23:30 (Hằng ngày)</li>
                        </ul>
                    </div>
                </div>

                <div class="home-footer-bottom">
                    <span class="home-footer-copy">© 2026 CineGo Đà Nẵng. Bảo lưu mọi quyền.</span>
                    <span class="home-footer-copy">123 Bạch Đằng, Quận Hải Châu, TP. Đà Nẵng</span>
                </div>
            </div>
        `;

        syncMobileNavClearance();
    }

    // Cuộn chính xác tới section theo ID, trừ chiều cao thanh điều hướng cố định
    function scrollToSection(sectionId, smooth = true) {
        const target = document.getElementById(sectionId);
        if (!target) return false;

        const header = document.querySelector('.site-header');
        const headerHeight = header ? header.getBoundingClientRect().height : 72;
        const targetTop = target.getBoundingClientRect().top + window.scrollY - headerHeight - 8;

        window.scrollTo({
            top: Math.max(0, targetTop),
            behavior: smooth ? 'smooth' : 'auto'
        });
        return true;
    }

    function initUnifiedChrome() {
        renderUnifiedPublicNav();
        renderUnifiedPublicFooter();
    }

    // Xử lý click link anchor cùng trang (#scheduleSection, #movieShowtimesSection) để luôn cuộn đúng vị trí
    document.addEventListener('click', (event) => {
        const link = event.target.closest('a[href]');
        if (!link) return;

        const rawHref = (link.getAttribute('href') || '').trim();
        if (!rawHref.includes('#')) return;

        const [pathPart, hashId] = rawHref.split('#');
        if (!hashId) return;

        const currentFile = (window.location.pathname.split('/').pop() || 'index.html').toLowerCase();
        const isSamePage = pathPart === '' || pathPart.toLowerCase() === currentFile;
        if (!isSamePage) return;

        if (document.getElementById(hashId)) {
            event.preventDefault();
            if (window.location.hash !== `#${hashId}`) {
                history.replaceState(null, '', `#${hashId}`);
                initUnifiedChrome();
            }
            scrollToSection(hashId, true);
        }
    });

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
            ? `<a href="${adminPrefix}index.html" class="btn btn-outline btn-sm nav-admin-btn" aria-label="Trang quản trị" title="Trang quản trị">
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
        resolvePosterUrl,
        confirmModal,
        renderLoadingState,
        renderEmptyState,
        renderErrorState,
        scrollToSection,
        getUser: () => currentUser,
        getCsrfToken: () => csrfToken,
        setCsrfToken: (token) => { csrfToken = token; }
    };
})();
