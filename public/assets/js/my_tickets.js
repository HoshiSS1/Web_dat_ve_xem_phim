/**
 * ============================================================================
 * TÊN FILE: public/assets/js/my_tickets.js
 * MỤC ĐÍCH: Điều khiển hiển thị và tương tác cho:
 *           1. Trang Vé điện tử (public/ticket-result.html) — dạng cuống vé đục lỗ + QR SVG
 *           2. Trang "Vé của tôi" (public/my-tickets.html) — tra cứu & hủy vé >= 2 giờ
 * ============================================================================
 */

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
        return Number(amount || 0).toLocaleString('vi-VN') + ' đ';
    }

    function getPaymentMethodLabel(method) {
        if (method === 'SIMULATED_MOMO') return 'Ví MoMo (Mô phỏng)';
        if (method === 'SIMULATED_ATM') return 'Thẻ ATM Nội địa (Mô phỏng)';
        return 'VietQR Ngân hàng (Mô phỏng)';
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
            rects += `<rect x="${ox}" y="${oy}" width="7" height="7" fill="none" stroke="#090c12" stroke-width="1"/>`;
            rects += `<rect x="${ox + 1.5}" y="${oy + 1.5}" width="4" height="4" fill="#090c12"/>`;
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
                    rects += `<rect x="${c}" y="${r}" width="1" height="1" fill="#090c12"/>`;
                }
            }
        }

        return `
            <svg viewBox="0 0 ${size} ${size}" width="124" height="124" role="img" aria-label="Mã QR mô phỏng cho mã vé ${e(str)}">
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
            ? '<span class="ticket-status-pill paid"><span class="ticket-status-full">Đã xác nhận — Vé hợp lệ</span><span class="ticket-status-short">Vé hợp lệ</span></span>'
            : '<span class="ticket-status-pill cancelled">Đơn vé đã hủy</span>';

        const guideText = isPaid
            ? `Xuất trình mã vé <strong>${e(t.booking_code)}</strong> tại quầy soát vé giả định trước giờ chiếu 15 phút. Bạn có thể tự hủy vé trực tuyến trong mục Vé của tôi khi còn cách giờ chiếu ít nhất 2 giờ.`
            : `Các ghế thuộc mã vé <strong>${e(t.booking_code)}</strong> đã được mở trống lại trên sơ đồ phòng chiếu. Thông tin vé vẫn lưu lại để bạn đối chiếu lịch sử.`;

        const bookedAtHtml = t.booked_at
            ? `<div class="eticket-issued-at">Xuất vé lúc ${e(CineGoAPI.formatDateTimeVi(t.booked_at))}</div>`
            : '';

        container.innerHTML = `
            <article class="eticket-card">
                <div class="eticket-main">
                    <div class="eticket-top-meta">
                        <span class="eticket-cinema-brand">CineGo Cinema Đà Nẵng • Vé điện tử</span>
                        ${statusBadge}
                    </div>

                    <div class="eticket-film-row">
                        <img
                            src="${e(t.poster_url)}"
                            alt="${e(t.movie_title)}"
                            class="eticket-poster"
                            onerror="this.onerror=null;this.src='assets/img/no-poster.png';"
                        >
                        <div class="eticket-film-info">
                            <span class="age-badge is-static age-${e(t.age_rating)}">Độ tuổi ${e(t.age_rating)}</span>
                            <h1 class="eticket-film-title">${e(t.movie_title)}</h1>
                            <p class="eticket-film-sub">${e(t.movie_genre)} • ${Number(t.duration_minutes)} phút</p>
                        </div>
                    </div>

                    <div class="eticket-specs-grid">
                        <div class="eticket-spec-item">
                            <div class="info-item-label">Phòng chiếu</div>
                            <div class="info-item-value">${e(t.room_name)} (${e(t.screen_type)})</div>
                        </div>
                        <div class="eticket-spec-item">
                            <div class="info-item-label">Ngày &amp; Giờ chiếu</div>
                            <div class="info-item-value highlight-gold">${e(t.start_clock)} ~ ${e(t.end_clock)} • ${e(CineGoAPI.formatDateVi(t.show_date))}</div>
                        </div>
                        <div class="eticket-spec-item">
                            <div class="info-item-label">Vị trí ghế</div>
                            <div class="info-item-value highlight-seat">${e(t.seat_snapshot)}</div>
                        </div>
                        <div class="eticket-spec-item">
                            <div class="info-item-label">Khách hàng &amp; Thanh toán</div>
                            <div class="info-item-value">${e(t.customer_name)} • ${e(getPaymentMethodLabel(t.payment_method))}</div>
                        </div>
                    </div>

                    <p class="eticket-guide">${guideText}</p>

                    <div class="eticket-actions">
                        <button type="button" id="btnPrintTicket" class="btn btn-primary">In vé điện tử</button>
                        ${isPaid ? '<button type="button" id="btnDownloadIcs" class="btn btn-outline">Lưu lịch nhắc (.ics)</button>' : ''}
                        ${isPaid ? '<button type="button" id="btnOpenGatePass" class="btn btn-outline">Chế độ soát vé sáng rõ</button>' : ''}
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
                    <span class="eticket-qr-note">Mã QR mô phỏng</span>
                    <div class="eticket-code-row">
                        <div class="eticket-code-badge">${e(t.booking_code)}</div>
                        <button type="button" id="btnCopyTicketCode" class="btn btn-outline btn-sm eticket-copy-btn" title="Sao chép mã vé">
                            Sao chép
                        </button>
                    </div>
                    <div>
                        <div class="info-item-label">Tổng tiền mô phỏng</div>
                        <div class="eticket-stub-amount">${formatCurrency(t.total_amount)}</div>
                        ${bookedAtHtml}
                    </div>
                </aside>
            </article>

            <!-- === [PHẦN 4 - IDEA #2: THẺ SOÁT VÉ ĐỘ SÁNG CAO OFFLINE] START === -->
            <div id="gatePassOverlay" class="modal-overlay gate-pass-overlay" role="dialog" aria-modal="true" aria-labelledby="gatePassTitle">
                <div class="gate-pass-card">
                    <div class="gate-pass-head">
                        <span id="gatePassTitle">THẺ SOÁT VÉ ĐỘ TƯƠNG PHẢN CAO</span>
                        <button type="button" id="btnCloseGatePass" class="gate-pass-close" aria-label="Đóng chế độ soát vé">✕</button>
                    </div>
                    <div class="gate-pass-qr">
                        ${buildSimulatedQrSvg(t.booking_code).replace('width="124" height="124"', 'width="196" height="196"')}
                    </div>
                    <div class="gate-pass-code">${e(t.booking_code)}</div>
                    <div class="gate-pass-meta">
                        <strong>${e(t.movie_title)}</strong>
                        <span>${e(t.room_name)} • ${e(t.start_clock)} (${e(CineGoAPI.formatDateVi(t.show_date))})</span>
                        <span>Ghế: <strong>${e(t.seat_snapshot)}</strong></span>
                    </div>
                    <p class="gate-pass-note">Nền sáng giúp máy quét giả định đọc mã nhanh trong sảnh rạp tối.</p>
                </div>
            </div>
            <!-- === [PHẦN 4 - IDEA #2] END === -->
        `;

        const btnPrint = document.getElementById('btnPrintTicket');
        if (btnPrint) {
            btnPrint.addEventListener('click', () => window.print());
        }

        /* === [PHẦN 4 - IDEA #2: SAO CHÉP MÃ, XUẤT LỊCH .ICS NHẮC HẠN HỦY 2H & CHẾ ĐỘ SOÁT VÉ] START === */
        if (!window.CINEGO_DISABLE_IDEA_2) {
            bindOfflineTicketUtilities(t);
        }
        /* === [PHẦN 4 - IDEA #2] END === */
    }

    function bindOfflineTicketUtilities(t) {
        const btnCopy = document.getElementById('btnCopyTicketCode');
        if (btnCopy) {
            btnCopy.addEventListener('click', async () => {
                const code = String(t.booking_code || '');
                try {
                    if (navigator.clipboard && navigator.clipboard.writeText) {
                        await navigator.clipboard.writeText(code);
                    } else {
                        const tmp = document.createElement('textarea');
                        tmp.value = code;
                        document.body.appendChild(tmp);
                        tmp.select();
                        document.execCommand('copy');
                        tmp.remove();
                    }
                    btnCopy.textContent = 'Đã chép mã';
                    setTimeout(() => { btnCopy.textContent = 'Sao chép'; }, 2000);
                } catch (_) {}
            });
        }

        const btnIcs = document.getElementById('btnDownloadIcs');
        if (btnIcs) {
            btnIcs.addEventListener('click', () => {
                // Escape chuẩn RFC 5545 cho tệp iCalendar (.ics): \ ; , và ký tự xuống dòng
                const icsEscape = (val) => String(val ?? '')
                    .replace(/\\/g, '\\\\')
                    .replace(/;/g, '\\;')
                    .replace(/,/g, '\\,')
                    .replace(/\r\n|\r|\n/g, '\\n');

                const toIcsLocal = (rawDt, fallbackDate, fallbackClock) => {
                    const m = String(rawDt || '').match(/^(\d{4})-(\d{2})-(\d{2})[T\s](\d{2}):(\d{2})/);
                    if (m) return `${m[1]}${m[2]}${m[3]}T${m[4]}${m[5]}00`;
                    const d = CineGoAPI.formatDateVi(fallbackDate).split('/');
                    const c = String(fallbackClock || '19:30').split(':');
                    if (d.length === 3) return `${d[2]}${d[1]}${d[0]}T${c[0] || '19'}${c[1] || '30'}00`;
                    return '20261128T193000';
                };

                // DTSTAMP bắt buộc là thời điểm khởi tạo tệp theo chuẩn UTC có hậu tố Z
                const dtStampUtc = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
                const dtStart = toIcsLocal(t.start_time, t.show_date, t.start_clock);
                const dtEnd = toIcsLocal(t.end_time, t.show_date, t.end_clock);
                const uidSafe = String(t.booking_code || 'CINEGO').replace(/[^A-Za-z0-9._-]/g, '');

                const summaryText = `Xem phim: ${t.movie_title} (${t.room_name})`;
                const locationText = `Rạp CineGo Đà Nẵng, ${t.room_name} (${t.screen_type || '2D'})`;
                const descriptionText = [
                    `Mã vé: ${t.booking_code}`,
                    `Bộ phim: ${t.movie_title}`,
                    `Phòng chiếu: ${t.room_name} (${t.screen_type || '2D'})`,
                    `Ghế đã đặt: ${t.seat_snapshot}`,
                    'Lưu ý: Bạn có thể tự hủy vé trực tuyến trong mục Vé của tôi khi còn trước giờ chiếu ít nhất 2 giờ.'
                ].join('\n');
                const alarmText = 'Còn 3 giờ nữa chiếu, hạn hủy vé trực tuyến còn 1 giờ';

                const icsLines = [
                    'BEGIN:VCALENDAR',
                    'VERSION:2.0',
                    'PRODID:-//CineGo Đà Nẵng//Vé Điện Tử Offline//VI',
                    'CALSCALE:GREGORIAN',
                    'BEGIN:VEVENT',
                    `UID:${uidSafe}@cinego.local`,
                    `DTSTAMP:${dtStampUtc}`,
                    `DTSTART:${dtStart}`,
                    `DTEND:${dtEnd}`,
                    `SUMMARY:${icsEscape(summaryText)}`,
                    `LOCATION:${icsEscape(locationText)}`,
                    `DESCRIPTION:${icsEscape(descriptionText)}`,
                    'BEGIN:VALARM',
                    'TRIGGER:-PT180M',
                    'ACTION:DISPLAY',
                    `DESCRIPTION:${icsEscape(alarmText)}`,
                    'END:VALARM',
                    'END:VEVENT',
                    'END:VCALENDAR'
                ].join('\r\n');

                const blob = new Blob([icsLines], { type: 'text/calendar;charset=utf-8' });
                const url = URL.createObjectURL(blob);
                const a = document.createElement('a');
                a.href = url;
                a.download = `${t.booking_code}.ics`;
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 1000);
            });
        }

        const gateOverlay = document.getElementById('gatePassOverlay');
        const btnOpenGate = document.getElementById('btnOpenGatePass');
        const btnCloseGate = document.getElementById('btnCloseGatePass');
        if (gateOverlay && btnOpenGate) {
            btnOpenGate.addEventListener('click', () => gateOverlay.classList.add('open'));
            if (btnCloseGate) {
                btnCloseGate.addEventListener('click', () => gateOverlay.classList.remove('open'));
            }
            gateOverlay.addEventListener('click', (ev) => {
                if (ev.target === gateOverlay) gateOverlay.classList.remove('open');
            });
            document.addEventListener('keydown', (ev) => {
                if (ev.key === 'Escape' && gateOverlay.classList.contains('open')) {
                    gateOverlay.classList.remove('open');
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
                    'Chọn suất chiếu yêu thích để giữ ghế trong 5 phút và nhận mã vé điện tử ngay.',
                    '<a href="index.html#scheduleSection" class="btn btn-primary btn-sm">Chọn suất chiếu &amp; Đặt vé</a>'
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
                                data-seats="${e(t.seat_snapshot)}"
                            >
                                Hủy vé • suất chiếu sau ~${hoursLeft} giờ
                            </button>
                        `;
                    } else {
                        cancelSectionHtml = `
                            <span class="ticket-cancel-locked">Không hủy được: còn dưới 2 giờ đến giờ chiếu</span>
                        `;
                    }
                }

                return `
                    <article class="ticket-row-card ${isPaid ? '' : 'cancelled'}">
                        <a href="ticket-result.html?code=${encodeURIComponent(t.booking_code)}">
                            <img
                                src="${e(t.poster_url)}"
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
                                <span>Suất <strong>${e(t.start_clock)} ~ ${e(t.end_clock)}</strong> • ${e(CineGoAPI.formatDateVi(t.show_date))}</span>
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
            const bookingCode = btn.getAttribute('data-booking-code');
            const seats = btn.getAttribute('data-seats');

            const confirmed = window.confirm(
                `Bạn có chắc chắn muốn hủy vé ${bookingCode} (Ghế: ${seats}) không?\n\n` +
                `Sau khi hủy, các ghế (${seats}) sẽ lập tức mở trống lại trên sơ đồ phòng chiếu.`
            );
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
