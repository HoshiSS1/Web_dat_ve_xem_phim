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
            } catch (_) {}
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

    async function syncSession() {
        const res = await request('auth.php?action=me', { method: 'GET' });
        if (res.success) {
            currentUser = res.data.user || null;
            csrfToken = res.data.csrf_token || '';
        }
        renderNavbarAuth();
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

        navAuthArea.innerHTML = `
            ${adminLinkHtml}
            <div class="user-pill" title="${escapeHtml(currentUser.email || '')}">
                <svg class="inline-svg-icon" viewBox="0 0 24 24" fill="none" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"></path>
                    <circle cx="12" cy="7" r="4"></circle>
                </svg>
                <span class="user-pill-name">${escapeHtml(currentUser.full_name)}</span>
                <span class="${roleClass}">${roleLabel}</span>
            </div>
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
                        } catch (_) {}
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
