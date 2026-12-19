// public/assets/js/my_tickets.js

document.addEventListener('DOMContentLoaded', async () => {
    const e = CineGoAPI.escapeHtml;

    const currentUser = await CineGoAPI.syncSession();
    const pageType = document.body.getAttribute('data-page') || 'my-tickets';

    if (!currentUser) {
        const returnUrl = encodeURIComponent(window.location.pathname.split('/').pop() + window.location.search);
        window.location.href = `login.html?return_url=${returnUrl}`;
        return;
    }

    if (pageType === 'ticket-result') {
        await initTicketResultPage();
    } else {
        await initMyTicketsPage();
    }

    function formatCurrency(amount) {
        return Number(amount || 0).toLocaleString('vi-VN') + '\u00A0đ';
    }

    function getPaymentMethodLabel(method) {
        const map = {
            SIMULATED_QR: 'Chuyển khoản VietQR (thử nghiệm)',
            SIMULATED_MOMO: 'Ví MoMo (thử nghiệm)',
            SIMULATED_ATM: 'Thẻ ATM nội địa (thử nghiệm)'
        };
        return map[String(method || '').toUpperCase()] || 'Thanh toán thử nghiệm';
    }

    /**
     * Sinh mã QR SVG tất định từ chuỗi booking_code (chạy 100% offline, sắc nét khi in)
     */
    function buildSimulatedQrSvg(codeStr) {
        const size = 21;
        let hash = 2166136261;
        const str = String(codeStr || 'CINEGO');
        for (let i = 0; i < str.length; i++) {
            hash ^= str.charCodeAt(i);
            hash = Math.imul(hash, 16777619);
        }

        const isFinderZone = (r, c) =>
            (r < 8 && c < 8) || (r < 8 && c >= size - 8) || (r >= size - 8 && c < 8);

        let rects = '';
        const drawFinder = (ox, oy) => {
            rects += `<rect x="${ox}" y="${oy}" width="7" height="7" fill="none" stroke="#1c1917" stroke-width="1"/>`;
            rects += `<rect x="${ox + 1.5}" y="${oy + 1.5}" width="4" height="4" fill="#1c1917"/>`;
        };

        drawFinder(0.5, 0.5);
        drawFinder(size - 7.5, 0.5);
        drawFinder(0.5, size - 7.5);

        let seed = hash >>> 0;
        for (let r = 0; r < size; r++) {
            for (let c = 0; c < size; c++) {
                if (isFinderZone(r, c)) continue;
                seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
                const on = (r === 6 || c === 6) ? ((r + c) % 2 === 0) : ((seed & 3) !== 0);
                if (on) {
                    rects += `<rect x="${c}" y="${r}" width="1" height="1" fill="#1c1917"/>`;
                }
            }
        }

        return `
            <svg viewBox="0 0 ${size} ${size}" width="124" height="124" role="img" aria-label="Mã QR cho mã vé ${e(str)}">
                <rect width="${size}" height="${size}" fill="#ffffff"/>
                ${rects}
            </svg>
        `;
    }

    /* ========================================================================
     * PHẦN 1: TRANG VÉ ĐIỆN TỬ DẠNG CUỐNG VÉ ĐỤC LỖ (public/ticket-result.html)
     * ======================================================================== */
    async function initTicketResultPage() {
        const container = document.getElementById('ticketResultContainer');
        const urlParams = new URLSearchParams(window.location.search);
        const bookingCode = (urlParams.get('code') || '').trim();
        const emailJustSent = urlParams.get('mail') === '1';

        if (!bookingCode) {
            container.innerHTML = CineGoAPI.renderEmptyState(
                'Không tìm thấy mã vé trên đường dẫn',
                'Mời bạn mở lại vé từ danh sách Vé của tôi để xem mã QR và chi tiết ghế.',
                '<a href="my-tickets.html" class="btn btn-primary btn-sm">Xem danh sách Vé của tôi</a>'
            );
            return;
        }

        const res = await CineGoAPI.request(`bookings.php?action=detail&code=${encodeURIComponent(bookingCode)}`);
        if (!res.success || !res.data.ticket) {
            container.innerHTML = res.isNetworkError
                ? CineGoAPI.renderErrorState(res.message)
                : CineGoAPI.renderEmptyState(
                    res.message || 'Không tìm thấy vé điện tử',
                    'Mã vé không tồn tại hoặc thuộc về tài khoản thành viên khác.',
                    '<a href="my-tickets.html" class="btn btn-primary btn-sm">Quay về Vé của tôi</a>'
                );
            return;
        }

        const t = res.data.ticket;
        const isPaid = t.status === 'paid';
        const statusBadge = isPaid
            ? '<span class="ticket-status-pill paid"><span class="ticket-status-full">Đã xác nhận — vé hợp lệ</span><span class="ticket-status-short">Vé hợp lệ</span></span>'
            : '<span class="ticket-status-pill cancelled">Đơn đặt vé đã hủy</span>';

        const guideText = isPaid
            ? `Xuất trình mã vé <strong>${e(t.booking_code)}</strong> tại quầy trước giờ chiếu 15\u00A0phút. Có thể hủy vé trực tuyến trước giờ chiếu ít nhất 2\u00A0giờ.`
            : `Các ghế thuộc mã vé <strong>${e(t.booking_code)}</strong> đã được mở trống lại trên sơ đồ phòng chiếu.`;

        const bookedAtHtml = t.booked_at
            ? `<div class="eticket-issued-at">Xuất vé lúc ${e(CineGoAPI.formatDateTimeVi(t.booked_at))}</div>`
            : '';

        const emailNoticeHtml = (emailJustSent && isPaid && t.customer_email)
            ? `<div class="alert-box show alert-success" role="status" style="margin-bottom:16px;">Email xác nhận vé điện tử đã được gửi tới <strong>${e(t.customer_email)}</strong>. Nếu chưa thấy, bạn hãy kiểm tra thêm mục Thư rác / Quảng cáo.</div>`
            : '';

        container.innerHTML = `
            ${emailNoticeHtml}
            <article class="eticket-card">
                <div class="eticket-main">
                    <div class="eticket-top-meta">
                        <span class="eticket-cinema-brand">CineGo Đà\u00A0Nẵng • Vé điện tử</span>
                        ${statusBadge}
                    </div>

                    <div class="eticket-film-row">
                        <img
                            src="${e(CineGoAPI.resolvePosterUrl(t.poster_url))}"
                            alt="${e(t.movie_title)}"
                            class="eticket-poster"
                            onerror="this.onerror=null;this.src='assets/img/no-poster.png';"
                        >
                        <div class="eticket-film-info">
                            <span class="age-badge is-static age-${e(t.age_rating)}">Độ tuổi ${e(t.age_rating)}</span>
                            <h1 class="eticket-film-title">${e(t.movie_title)}</h1>
                            <p class="eticket-film-sub">${e(t.movie_genre)} • ${Number(t.duration_minutes)}\u00A0phút</p>
                        </div>
                    </div>

                    <div class="eticket-specs-grid">
                        <div class="eticket-spec-item">
                            <div class="info-item-label">Phòng chiếu</div>
                            <div class="info-item-value">${e(t.room_name)} (${e(t.screen_type)})</div>
                        </div>
                        <div class="eticket-spec-item">
                            <div class="info-item-label">Ngày &amp; giờ chiếu</div>
                            <div class="info-item-value highlight-accent">${e(t.start_clock)} – ${e(t.end_clock)} • ${e(CineGoAPI.formatDateVi(t.show_date))}</div>
                        </div>
                        <div class="eticket-spec-item">
                            <div class="info-item-label">Vị trí ghế</div>
                            <div class="info-item-value highlight-seat">${e(t.seat_snapshot)}</div>
                        </div>
                        <div class="eticket-spec-item">
                            <div class="info-item-label">Khách hàng &amp; thanh toán</div>
                            <div class="info-item-value">${e(t.customer_name)} • <span class="eticket-pay-method">${e(getPaymentMethodLabel(t.payment_method))}</span></div>
                        </div>
                    </div>

                    <p class="eticket-guide">${guideText}</p>

                    <div class="eticket-actions">
                        <button type="button" id="btnPrintTicket" class="btn btn-primary">In vé điện tử</button>
                        <a href="my-tickets.html" class="btn btn-outline">Xem trong Vé của tôi</a>
                        <a href="index.html#scheduleSection" class="btn btn-outline">Đặt thêm suất khác</a>
                    </div>
                </div>

                <div class="eticket-perforation" aria-hidden="true">
                    <div class="eticket-perf-line"></div>
                </div>

                <aside class="eticket-stub">
                    <span class="eticket-stub-eyebrow">Cuống soát vé</span>
                    <div class="eticket-qr-frame">
                        ${buildSimulatedQrSvg(t.booking_code)}
                    </div>
                    <span class="eticket-qr-note">Mã QR vé điện tử</span>
                    <div class="eticket-code-row">
                        <div class="eticket-code-badge">${e(t.booking_code)}</div>
                        <button type="button" id="btnCopyTicketCode" class="btn btn-outline btn-sm eticket-copy-btn" title="Sao chép mã vé">
                            Sao chép
                        </button>
                    </div>
                    <div>
                        <div class="info-item-label">Tổng tiền</div>
                        <div class="eticket-stub-amount">${formatCurrency(t.total_amount)}</div>
                        ${bookedAtHtml}
                    </div>
                </aside>
            </article>
        `;

        const btnPrint = document.getElementById('btnPrintTicket');
        if (btnPrint) {
            btnPrint.addEventListener('click', () => window.print());
        }

        const btnCopy = document.getElementById('btnCopyTicketCode');
        if (btnCopy) {
            btnCopy.addEventListener('click', async () => {
                const code = String(t.booking_code || '');
                let copied = false;
                if (navigator.clipboard && navigator.clipboard.writeText) {
                    try {
                        await navigator.clipboard.writeText(code);
                        copied = true;
                    } catch (_) { }
                }
                if (!copied) {
                    try {
                        const tmp = document.createElement('textarea');
                        tmp.value = code;
                        tmp.setAttribute('readonly', '');
                        tmp.style.position = 'fixed';
                        tmp.style.opacity = '0';
                        document.body.appendChild(tmp);
                        tmp.select();
                        copied = document.execCommand('copy');
                        tmp.remove();
                    } catch (_) { }
                }
                if (copied) {
                    btnCopy.textContent = 'Đã chép mã';
                    setTimeout(() => { btnCopy.textContent = 'Sao chép'; }, 2000);
                }
            });
        }
    }

    /* ========================================================================
     * PHẦN 2: TRANG DANH SÁCH "VÉ CỦA TÔI" & HỦY VÉ (public/my-tickets.html)
     * ======================================================================== */
    async function initMyTicketsPage() {
        const container = document.getElementById('myTicketsContainer');
        const alertBox = document.getElementById('myTicketsAlert');

        function showAlert(msg, type = 'success') {
            alertBox.textContent = msg;
            alertBox.className = `alert-box show ${type === 'success' ? 'alert-success' : 'alert-error'}`;
        }

        async function loadTickets() {
            container.innerHTML = CineGoAPI.renderLoadingState('Đang tải danh sách vé của bạn...');

            const res = await CineGoAPI.request('bookings.php?action=my_tickets');
            if (!res.success) {
                container.innerHTML = CineGoAPI.renderErrorState(res.message);
                return;
            }

            const tickets = res.data.tickets || [];
            if (tickets.length === 0) {
                container.innerHTML = CineGoAPI.renderEmptyState(
                    'Bạn chưa có đơn đặt vé nào tại CineGo',
                    'Chọn suất chiếu yêu thích để giữ ghế trong 5\u00A0phút và nhận mã vé điện tử ngay.',
                    '<a href="index.html#scheduleSection" class="btn btn-primary btn-sm">Chọn suất chiếu &amp; đặt vé</a>'
                );
                return;
            }

            container.innerHTML = tickets.map((t) => {
                const isPaid = t.status === 'paid';
                const statusBadge = isPaid
                    ? '<span class="ticket-status-pill paid">Đã xác nhận</span>'
                    : `<span class="ticket-status-pill cancelled">Đã hủy${t.cancelled_at ? ` (${e(CineGoAPI.formatDateTimeVi(t.cancelled_at))})` : ''}</span>`;

                let cancelSectionHtml = '';
                if (isPaid) {
                    if (t.can_cancel) {
                        const hoursLeft = Math.floor(t.minutes_until_start / 60);
                        cancelSectionHtml = `
                            <button
                                type="button"
                                class="btn btn-danger btn-sm btn-cancel-ticket"
                                data-booking-id="${Number(t.booking_id)}"
                                data-booking-code="${e(t.booking_code)}"
                                data-movie="${e(t.movie_title)}"
                                data-showtime="${e(t.start_clock)} • ${e(CineGoAPI.formatDateVi(t.show_date))}"
                                data-seats="${e(t.seat_snapshot)}"
                            >
                                Hủy vé • còn khoảng ${hoursLeft}\u00A0giờ
                            </button>
                        `;
                    } else {
                        const lockReason = Number(t.minutes_until_start) <= 0
                            ? 'Suất chiếu đã diễn ra'
                            : 'Không hủy được: còn dưới 2\u00A0giờ đến giờ chiếu';
                        cancelSectionHtml = `
                            <span class="ticket-cancel-locked">${lockReason}</span>
                        `;
                    }
                }

                return `
                    <article class="ticket-row-card ${isPaid ? '' : 'cancelled'}">
                        <a href="ticket-result.html?code=${encodeURIComponent(t.booking_code)}">
                            <img
                                src="${e(CineGoAPI.resolvePosterUrl(t.poster_url))}"
                                alt="${e(t.movie_title)}"
                                class="ticket-row-poster"
                                loading="lazy"
                                onerror="this.onerror=null;this.src='assets/img/no-poster.png';"
                            >
                        </a>

                        <div>
                            <div class="ticket-row-head">
                                <span class="ticket-row-code">${e(t.booking_code)}</span>
                                ${statusBadge}
                            </div>

                            <h3 class="ticket-row-title">
                                <a href="ticket-result.html?code=${encodeURIComponent(t.booking_code)}">
                                    ${e(t.movie_title)}
                                </a>
                            </h3>

                            <div class="ticket-row-meta">
                                <span><strong>${e(t.room_name)}</strong> (${e(t.screen_type)})</span>
                                <span>Suất <strong>${e(t.start_clock)} – ${e(t.end_clock)}</strong> • ${e(CineGoAPI.formatDateVi(t.show_date))}</span>
                                <span>Ghế <strong>${e(t.seat_snapshot)}</strong></span>
                                <span>Đặt lúc ${e(CineGoAPI.formatDateTimeVi(t.booked_at))}</span>
                            </div>
                        </div>

                        <div class="ticket-row-actions">
                            <div class="ticket-row-price">${formatCurrency(t.total_amount)}</div>
                            <div class="ticket-row-btns">
                                <a href="ticket-result.html?code=${encodeURIComponent(t.booking_code)}" class="btn btn-outline btn-sm">
                                    Xem vé điện tử
                                </a>
                                ${cancelSectionHtml}
                            </div>
                        </div>
                    </article>
                `;
            }).join('');

            container.querySelectorAll('.btn-cancel-ticket').forEach((btn) => {
                btn.addEventListener('click', () => handleCancelTicketClick(btn));
            });
        }

        async function handleCancelTicketClick(btn) {
            const bookingId = Number(btn.getAttribute('data-booking-id'));
            const bookingCode = btn.getAttribute('data-booking-code') || '';
            const movieTitle = btn.getAttribute('data-movie') || '';
            const showtimeLabel = btn.getAttribute('data-showtime') || '';
            const seats = btn.getAttribute('data-seats') || '';

            const confirmed = await CineGoAPI.confirmModal({
                title: 'Xác nhận hủy đơn đặt vé?',
                descriptionHtml: `
                    <p class="cg-confirm-text">
                        Bạn sắp hủy mã vé <strong>${e(bookingCode)}</strong>${movieTitle ? ` của phim <strong>${e(movieTitle)}</strong>` : ''}${showtimeLabel ? ` (suất ${e(showtimeLabel)})` : ''}.
                    </p>
                    <p class="cg-confirm-subtext">
                        Sau khi xác nhận, ghế <strong>${e(seats)}</strong> sẽ lập tức mở trống lại trên sơ đồ phòng chiếu cho khách khác đặt.
                    </p>
                `,
                confirmLabel: 'Xác nhận hủy vé',
                cancelLabel: 'Giữ lại vé',
                variant: 'danger',
                triggerEl: btn
            });
            if (!confirmed) return;

            const originalLabel = btn.textContent.trim();
            btn.disabled = true;
            btn.classList.add('is-loading');
            btn.textContent = 'Đang hủy vé...';

            const res = await CineGoAPI.request('bookings.php?action=cancel', {
                method: 'POST',
                body: { booking_id: bookingId }
            });

            if (!res.success) {
                showAlert(res.message || 'Không thể hủy vé.', 'error');
                btn.disabled = false;
                btn.classList.remove('is-loading');
                btn.textContent = originalLabel;
                return;
            }

            showAlert(res.message, 'success');
            await loadTickets();
        }

        await loadTickets();
    }
});
