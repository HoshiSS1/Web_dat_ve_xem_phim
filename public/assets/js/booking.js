// public/assets/js/booking.js

document.addEventListener('DOMContentLoaded', async () => {
    const e = CineGoAPI.escapeHtml;

    const urlParams = new URLSearchParams(window.location.search);
    const showtimeId = Number(urlParams.get('showtime_id') || 0);

    const seatRowsContainer = document.getElementById('seatRowsContainer');
    const seatScrollShell = document.getElementById('seatScrollShell');
    const seatScrollViewport = document.getElementById('seatScrollViewport');
    const seatScrollHint = document.getElementById('seatScrollHint');
    const seatActionAlert = document.getElementById('seatActionAlert');
    const holdTimerBox = document.getElementById('holdTimerBox');
    const holdTimerClock = document.getElementById('holdTimerClock');
    const pollingStatusText = document.getElementById('pollingStatusText');
    const guestLoginNotice = document.getElementById('guestLoginNotice');
    const linkLoginWithReturn = document.getElementById('linkLoginWithReturn');
    const btnReleaseAll = document.getElementById('btnReleaseAll');
    const btnProceedCheckout = document.getElementById('btnProceedCheckout');

    // Thanh tóm tắt nổi trên Mobile
    const mobileBarSeats = document.getElementById('mobileBarSeats');
    const mobileBarTimer = document.getElementById('mobileBarTimer');
    const mobileBarTotal = document.getElementById('mobileBarTotal');
    const btnMobileProceedCheckout = document.getElementById('btnMobileProceedCheckout');
    const toastStack = document.getElementById('bookingToastStack');

    // Modal Thanh toán
    const checkoutModalOverlay = document.getElementById('checkoutModalOverlay');
    const checkoutModalAlert = document.getElementById('checkoutModalAlert');
    const modalHoldClockBadge = document.getElementById('modalHoldClockBadge');
    const simulatedQrBrand = document.getElementById('simulatedQrBrand');
    const simulatedQrCaption = document.getElementById('simulatedQrCaption');
    const paymentMethodSelector = document.getElementById('paymentMethodSelector');
    const btnCloseCheckoutModal = document.getElementById('btnCloseCheckoutModal');
    const btnCancelModal = document.getElementById('btnCancelModal');
    const btnConfirmSimulatedPayment = document.getElementById('btnConfirmSimulatedPayment');

    let remainingSeconds = 0;
    let holdDurationSeconds = 300;
    let countdownTimerId = null;
    let pollingTimerId = null;
    let isSubmittingSeatAction = false;
    let stopPollingPermanently = false;
    let latestMapData = null;
    let selectedPaymentMethod = 'SIMULATED_QR';
    let modalSnapshotSeatIds = [];
    let wasPollingOffline = false;
    const prevSeatStateMap = new Map();

    const currentUser = await CineGoAPI.syncSession();

    if (!showtimeId || showtimeId <= 0) {
        seatRowsContainer.innerHTML = `
            <div class="empty-state">
                Không tìm thấy mã suất chiếu hợp lệ trên đường dẫn.
                <div class="empty-state-actions">
                    <a href="index.html" class="btn btn-primary btn-sm">Quay về trang chủ</a>
                </div>
            </div>
        `;
        const summaryHeader = document.getElementById('summaryMovieHeader');
        if (summaryHeader) {
            summaryHeader.innerHTML = '<div class="selected-empty-note">Chưa chọn suất chiếu hợp lệ.</div>';
        }
        if (pollingStatusText) {
            pollingStatusText.textContent = 'Chưa chọn suất chiếu để đồng bộ.';
        }
        return;
    }

    const currentReturnUrl = encodeURIComponent(`booking.html?showtime_id=${showtimeId}`);
    if (linkLoginWithReturn) {
        linkLoginWithReturn.href = `login.html?return_url=${currentReturnUrl}`;
    }

    if (!currentUser) {
        guestLoginNotice.classList.add('show');
    } else {
        guestLoginNotice.classList.remove('show');
    }

    await fetchSeatMap(false);
    startCountdownInterval();
    startPollingInterval();

    btnReleaseAll.addEventListener('click', handleReleaseAllClick);

    const btnBackToMovie = document.getElementById('btnBackToMovie');
    if (btnBackToMovie) {
        btnBackToMovie.addEventListener('click', async (ev) => {
            const heldCount = latestMapData && Array.isArray(latestMapData.my_held_seats)
                ? latestMapData.my_held_seats.length
                : 0;
            if (heldCount === 0) return;

            ev.preventDefault();
            const targetHref = btnBackToMovie.getAttribute('href') || 'index.html';
            const stMeta = latestMapData && latestMapData.showtime ? latestMapData.showtime : null;
            const heldCodes = (latestMapData.my_held_seats || []).map((s) => s.seat_code).join(', ');
            const stDesc = stMeta
                ? `<strong>${e(stMeta.movie_title)}</strong> (${e(stMeta.start_clock)} • ${e(stMeta.room_name)})`
                : 'suất chiếu hiện tại';

            const ok = await CineGoAPI.confirmModal({
                title: 'Đổi suất chiếu và nhả ghế đang giữ?',
                descriptionHtml: `
                    <p class="cg-confirm-text">
                        Bạn đang giữ tạm <strong>${heldCount}\u00A0ghế</strong> (${e(heldCodes)}) của phim ${stDesc}.
                    </p>
                    <p class="cg-confirm-subtext">
                        Nếu chuyển sang trang khác ngay bây giờ, các ghế đang giữ sẽ được mở trống lại cho khách khác chọn.
                    </p>
                `,
                confirmLabel: 'Nhả ghế & đổi suất',
                cancelLabel: 'Ở lại sơ đồ ghế',
                variant: 'danger',
                triggerEl: btnBackToMovie
            });
            if (!ok) return;

            try {
                await CineGoAPI.request('seats.php?action=release_all', {
                    method: 'POST',
                    body: { showtime_id: showtimeId }
                });
            } catch (_) {}
            window.location.href = targetHref;
        });
    }

    function triggerOpenCheckout() {
        if (!latestMapData || !latestMapData.my_held_seats || latestMapData.my_held_seats.length === 0) {
            showSeatAlert('Chưa có ghế nào đang được giữ cho đơn đặt vé này. Mời bạn bấm chọn ít nhất 1 ghế trống trên sơ đồ để tiếp tục.', 'error');
            return;
        }
        openCheckoutModal(latestMapData);
    }

    btnProceedCheckout.addEventListener('click', triggerOpenCheckout);
    if (btnMobileProceedCheckout) {
        btnMobileProceedCheckout.addEventListener('click', triggerOpenCheckout);
    }

    if (btnCloseCheckoutModal) {
        btnCloseCheckoutModal.addEventListener('click', () => {
            if (!isSubmittingSeatAction) closeCheckoutModal();
        });
    }
    if (btnCancelModal) {
        btnCancelModal.addEventListener('click', () => {
            if (!isSubmittingSeatAction) closeCheckoutModal();
        });
    }

    if (checkoutModalOverlay) {
        checkoutModalOverlay.addEventListener('click', (ev) => {
            if (ev.target === checkoutModalOverlay && !isSubmittingSeatAction) {
                closeCheckoutModal();
            }
        });
    }
    document.addEventListener('keydown', (ev) => {
        if (ev.key === 'Escape' && checkoutModalOverlay && checkoutModalOverlay.classList.contains('open') && !isSubmittingSeatAction) {
            closeCheckoutModal();
        }
    });

    if (btnConfirmSimulatedPayment) {
        btnConfirmSimulatedPayment.addEventListener('click', handleConfirmSimulatedPayment);
    }

    function selectPaymentMethod(option) {
        if (!paymentMethodSelector || !option) return;
        paymentMethodSelector.querySelectorAll('.payment-method-option').forEach((item) => {
            const selected = item === option;
            item.classList.toggle('active', selected);
            item.setAttribute('aria-checked', selected ? 'true' : 'false');
        });
        selectedPaymentMethod = option.dataset.method || 'SIMULATED_QR';
        const labels = {
            SIMULATED_QR: ['CINEGO • VIETQR', 'Mã QR thử nghiệm — không cần quét thật'],
            SIMULATED_MOMO: ['CINEGO • VÍ MOMO', 'Ví MoMo thử nghiệm — xác nhận bên dưới'],
            SIMULATED_ATM: ['CINEGO • THẺ ATM', 'Thẻ nội địa thử nghiệm — không trừ tiền thật']
        };
        const [brand, caption] = labels[selectedPaymentMethod] || labels.SIMULATED_QR;
        if (simulatedQrBrand) simulatedQrBrand.textContent = brand;
        if (simulatedQrCaption) simulatedQrCaption.textContent = caption;
    }

    if (paymentMethodSelector) {
        paymentMethodSelector.querySelectorAll('.payment-method-option').forEach((option) => {
            option.addEventListener('click', () => selectPaymentMethod(option));
            option.addEventListener('keydown', (event) => {
                if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    selectPaymentMethod(option);
                }
            });
        });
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

    function formatMmSs(totalSec) {
        const sec = Math.max(0, Math.floor(totalSec));
        const minutes = String(Math.floor(sec / 60)).padStart(2, '0');
        const seconds = String(sec % 60).padStart(2, '0');
        return `${minutes}:${seconds}`;
    }

    function getSeatTypeName(seatType) {
        if (seatType === 'vip') return 'Ghế VIP';
        if (seatType === 'couple') return 'Ghế đôi cho 2 người';
        return 'Ghế thường';
    }

    function showSeatAlert(message, type = 'error') {
        seatActionAlert.textContent = message;
        seatActionAlert.className = `alert-box show ${type === 'success' ? 'alert-success' : 'alert-error'}`;
    }

    function showToast(message, isWarn = false) {
        if (!toastStack) return;
        const item = document.createElement('div');
        item.className = `cinego-toast ${isWarn ? 'toast-warn' : ''}`;
        item.textContent = message;
        toastStack.appendChild(item);
        setTimeout(() => {
            item.remove();
        }, 3200);
    }

    async function handleSessionExpiredMidBooking(serverMsg) {
        await CineGoAPI.syncSession();
        if (guestLoginNotice) {
            guestLoginNotice.classList.add('show');
        }
        if (checkoutModalOverlay && checkoutModalOverlay.classList.contains('open')) {
            closeCheckoutModal();
        }
        showSeatAlert(
            serverMsg || 'Phiên đăng nhập vừa kết thúc (có thể do đăng xuất từ tab khác). Mời bạn đăng nhập lại để tiếp tục giữ ghế.',
            'error'
        );
        await fetchSeatMap(false);
    }

    async function fetchSeatMap(isBackgroundPoll = false) {
        if (stopPollingPermanently && isBackgroundPoll) {
            return;
        }
        if (isBackgroundPoll && isSubmittingSeatAction) {
            return;
        }

        const pollingWrap = pollingStatusText ? pollingStatusText.closest('.polling-indicator') : null;
        const res = await CineGoAPI.request(`seats.php?action=map&showtime_id=${showtimeId}`);
        if (!res.success) {
            if (!res.isNetworkError && (res.status === 400 || res.status === 404)) {
                stopPollingPermanently = true;
                if (pollingTimerId) {
                    clearInterval(pollingTimerId);
                    pollingTimerId = null;
                }
                if (pollingStatusText) {
                    pollingStatusText.textContent = 'Suất chiếu không còn mở bán — đã dừng đồng bộ tự động.';
                }
            }
            if (!isBackgroundPoll) {
                seatRowsContainer.innerHTML = res.isNetworkError
                    ? CineGoAPI.renderErrorState(res.message)
                    : CineGoAPI.renderEmptyState(
                        res.message || 'Không thể mở sơ đồ ghế cho suất chiếu này',
                        'Suất chiếu có thể đã qua giờ mở bán hoặc không tồn tại.',
                        '<a href="index.html#scheduleSection" class="btn btn-primary btn-sm">Chọn suất chiếu khác</a>'
                    );
                const summaryHeader = document.getElementById('summaryMovieHeader');
                if (summaryHeader && !latestMapData) {
                    summaryHeader.innerHTML = '<div class="selected-empty-note">Chưa tải được thông tin suất chiếu.</div>';
                }
            } else if (pollingStatusText && res.isNetworkError) {
                wasPollingOffline = true;
                if (pollingWrap) pollingWrap.classList.add('is-offline');
                pollingStatusText.textContent = 'Tạm mất kết nối mạng — đang tự động thử đồng bộ lại sau 3 giây...';
            }
            return;
        }

        if (pollingWrap) {
            pollingWrap.classList.remove('is-offline');
        }
        if (wasPollingOffline) {
            wasPollingOffline = false;
            showToast('Đã khôi phục kết nối và đồng bộ lại sơ đồ ghế.');
        }

        const changedSeatIds = detectBackgroundChanges(res.data.seats || [], isBackgroundPoll);
        renderAllBookingData(res.data, changedSeatIds);

        if (isBackgroundPoll && pollingStatusText) {
            const nowStr = new Date().toLocaleTimeString('vi-VN');
            pollingStatusText.textContent = `Đồng bộ trực tiếp mỗi 3 giây (Cập nhật lúc ${nowStr})`;
        }
    }

    function detectBackgroundChanges(incomingSeats, isBackgroundPoll) {
        const changedIds = new Set();
        const newlyHeldOther = [];
        const newlyBooked = [];

        incomingSeats.forEach((s) => {
            const sig = `${s.status}:${s.is_mine ? '1' : '0'}`;
            const prevSig = prevSeatStateMap.get(s.seat_id);

            if (isBackgroundPoll && prevSig && prevSig !== sig) {
                changedIds.add(s.seat_id);
                if (s.status === 'booked') {
                    newlyBooked.push(s.seat_code);
                } else if (s.status === 'held' && !s.is_mine) {
                    newlyHeldOther.push(s.seat_code);
                }
            }
            prevSeatStateMap.set(s.seat_id, sig);
        });

        if (isBackgroundPoll) {
            if (newlyBooked.length > 0) {
                showToast(`Ghế ${newlyBooked.join(', ')} vừa được đặt mua.`, true);
            } else if (newlyHeldOther.length > 0) {
                showToast(`Ghế ${newlyHeldOther.join(', ')} vừa được khách khác giữ tạm.`);
            }
        }

        return changedIds;
    }

    function renderAllBookingData(mapData, changedSeatIds = new Set()) {
        latestMapData = mapData;
        holdDurationSeconds = Number(mapData.hold_duration_seconds || 300);
        const st = mapData.showtime;
        const seats = mapData.seats || [];
        const myHeldSeats = mapData.my_held_seats || [];

        const btnBack = document.getElementById('btnBackToMovie');
        if (btnBack && st) {
            btnBack.href = `movie.html?id=${Number(st.movie_id)}`;
        }

        const screenLabel = document.getElementById('screenRoomLabel');
        if (screenLabel && st) {
            screenLabel.textContent = `MÀN HÌNH CHIẾU — ${st.room_name.toUpperCase()} (${st.screen_type.toUpperCase()})`;
        }

        renderSummarySidebar(st, myHeldSeats, mapData.my_total_amount || 0, seats);
        renderSeatGrid(seats, changedSeatIds);

        remainingSeconds = Number(mapData.my_remaining_seconds || 0);
        updateCountdownDisplay();
    }

    function renderSeatGrid(seats, changedSeatIds = new Set()) {
        if (seats.length === 0) {
            seatRowsContainer.innerHTML = '<div class="empty-state">Phòng chiếu này chưa có sơ đồ ghế.</div>';
            return;
        }

        const rowsMap = new Map();
        seats.forEach((seat) => {
            if (!rowsMap.has(seat.seat_row)) {
                rowsMap.set(seat.seat_row, []);
            }
            rowsMap.get(seat.seat_row).push(seat);
        });

        let maxColsInRoom = 0;
        rowsMap.forEach((rowSeats) => {
            if (rowSeats.length > maxColsInRoom) {
                maxColsInRoom = rowSeats.length;
            }
        });

        let html = '';
        rowsMap.forEach((rowSeats, rowLetter) => {
            const aisleAfterIndex = Math.floor(rowSeats.length / 2) - 1;

            const buttonsHtml = rowSeats.map((seat, idx) => {
                let stateClass = 'state-available';
                let isDisabled = false;
                let titleTip = `${seat.seat_code} - ${getSeatTypeName(seat.seat_type)} (${formatCurrency(seat.price)})`;

                if (seat.status === 'booked') {
                    stateClass = 'state-booked';
                    isDisabled = true;
                    titleTip = `Ghế ${seat.seat_code} đã được đặt`;
                } else if (seat.status === 'held') {
                    if (seat.is_mine) {
                        stateClass = 'state-mine';
                        titleTip = `Ghế ${seat.seat_code} bạn đang giữ (nhấn để bỏ chọn)`;
                    } else {
                        stateClass = 'state-held-other';
                        isDisabled = true;
                        titleTip = `Ghế ${seat.seat_code} đang được người khác giữ tạm (${formatMmSs(seat.remaining_seconds)})`;
                    }
                }

                const flashClass = changedSeatIds.has(seat.seat_id) ? 'seat-just-changed' : '';
                const aisleHtml = (idx === aisleAfterIndex && rowSeats.length >= 6)
                    ? '<span class="seat-aisle" aria-hidden="true"></span>'
                    : '';

                return `
                    <button
                        type="button"
                        class="seat-btn type-${e(seat.seat_type)} ${stateClass} ${flashClass}"
                        data-seat-id="${Number(seat.seat_id)}"
                        data-seat-code="${e(seat.seat_code)}"
                        data-status="${e(seat.status)}"
                        data-is-mine="${seat.is_mine ? '1' : '0'}"
                        title="${e(titleTip)}"
                        aria-label="${e(titleTip)}"
                        ${!isDisabled ? `aria-pressed="${seat.is_mine ? 'true' : 'false'}"` : ''}
                        ${isDisabled ? 'disabled' : ''}
                    >
                        <span>${e(seat.seat_code)}</span>
                    </button>${aisleHtml}
                `;
            }).join('');

            html += `
                <div class="seat-row">
                    <span class="row-label">${e(rowLetter)}</span>
                    ${buttonsHtml}
                    <span class="row-label">${e(rowLetter)}</span>
                </div>
            `;
        });

        seatRowsContainer.dataset.maxCols = String(maxColsInRoom || 8);
        seatRowsContainer.innerHTML = html;
        applyResponsiveSeatLayout();

        seatRowsContainer.querySelectorAll('.seat-btn:not(:disabled)').forEach((btn) => {
            btn.addEventListener('click', () => handleSeatClick(btn));
        });

    }

    /**
     * Tính kích thước ghế trực tiếp từ chiều rộng khung chứa (tối thiểu vùng chạm 36x36px)
     * và bật bóng mờ gợi ý cuộn ngang nếu phòng có nhiều cột hơn khung nhìn.
     */
    function applyResponsiveSeatLayout() {
        const viewportEl = seatScrollViewport || seatRowsContainer.parentElement;
        if (!viewportEl) return;

        const maxCols = Math.max(1, Number(seatRowsContainer.dataset.maxCols || 8));
        const availW = viewportEl.clientWidth;
        const isCompact = availW < 460;
        const hasAisle = maxCols >= 6;

        const labelW = isCompact ? 16 : 24;
        const gapPx = isCompact ? 3 : 7;
        const aislePx = hasAisle ? (isCompact ? 7 : 20) : 0;
        const gapCount = maxCols + 1 + (hasAisle ? 1 : 0);
        const fixedOverhead = (2 * labelW) + aislePx + (gapCount * gapPx) + 2;

        const rawSeatW = Math.floor((availW - fixedOverhead) / maxCols);
        const minTouchPx = 40;
        const seatW = Math.max(minTouchPx, Math.min(46, rawSeatW));
        const seatH = Math.max(40, Math.min(44, Math.round(seatW * 0.94)));

        seatRowsContainer.style.setProperty('--seat-w', `${seatW}px`);
        seatRowsContainer.style.setProperty('--seat-h', `${seatH}px`);
        seatRowsContainer.style.setProperty('--seat-gap', `${gapPx}px`);
        seatRowsContainer.style.setProperty('--seat-aisle-w', `${aislePx}px`);
        seatRowsContainer.style.setProperty('--row-label-w', `${labelW}px`);

        syncBottomBarsPadding();
        updateSeatScrollShadows(maxCols);
    }

    function syncBottomBarsPadding() {
        const mobileBarEl = document.getElementById('mobileBookingBar');
        const bottomNavEl = document.querySelector('.mobile-bottom-nav');
        const barH = (mobileBarEl && getComputedStyle(mobileBarEl).display !== 'none') ? mobileBarEl.offsetHeight : 0;
        const navH = (bottomNavEl && getComputedStyle(bottomNavEl).display !== 'none') ? bottomNavEl.offsetHeight : 0;
        const totalBottom = barH + navH;
        if (totalBottom > 0) {
            document.body.style.setProperty('--booking-bars-pad', `${totalBottom + 16}px`);
        } else {
            document.body.style.removeProperty('--booking-bars-pad');
        }
    }

    function updateSeatScrollShadows(maxColsOverride) {
        if (!seatScrollViewport || !seatScrollShell) return;
        const scrollLeft = seatScrollViewport.scrollLeft;
        const maxScroll = seatScrollViewport.scrollWidth - seatScrollViewport.clientWidth;
        const isScrollable = maxScroll > 3;

        seatScrollShell.classList.toggle('is-scrollable', isScrollable);
        seatScrollShell.classList.toggle('can-scroll-left', isScrollable && scrollLeft > 4);
        seatScrollShell.classList.toggle('can-scroll-right', isScrollable && scrollLeft < maxScroll - 4);

        if (seatScrollHint) {
            const cols = maxColsOverride || Number(seatRowsContainer.dataset.maxCols || 8);
            seatScrollHint.textContent = `Vuốt ngang để xem đủ ${cols} cột ghế →`;
            seatScrollHint.classList.toggle('visible', isScrollable && scrollLeft < 12);
        }
    }

    if (seatScrollViewport) {
        seatScrollViewport.addEventListener('scroll', () => updateSeatScrollShadows(), { passive: true });
    }
    window.addEventListener('resize', () => {
        if (seatRowsContainer.dataset.maxCols) {
            applyResponsiveSeatLayout();
        }
    });

    function computeSeatRowRanges(seats) {
        const typeRows = { standard: [], vip: [], couple: [] };
        (seats || []).forEach((s) => {
            if (typeRows[s.seat_type] && !typeRows[s.seat_type].includes(s.seat_row)) {
                typeRows[s.seat_type].push(s.seat_row);
            }
        });
        const fmt = (arr, fallback) => {
            if (!arr || arr.length === 0) return fallback;
            return arr.length === 1 ? `Hàng ${arr[0]}` : `Hàng ${arr[0]}–${arr[arr.length - 1]}`;
        };
        return {
            hasStandard: typeRows.standard.length > 0,
            hasVip: typeRows.vip.length > 0,
            hasCouple: typeRows.couple.length > 0,
            standardLabel: fmt(typeRows.standard, 'Hàng A–B'),
            vipLabel: fmt(typeRows.vip, 'Hàng C–E'),
            coupleLabel: fmt(typeRows.couple, 'Hàng cuối')
        };
    }

    function renderSummarySidebar(st, myHeldSeats, totalAmount, seats = []) {
        const headerEl = document.getElementById('summaryMovieHeader');
        const detailsEl = document.getElementById('summaryShowtimeDetails');
        const tiersEl = document.getElementById('summaryPriceTiers');
        const myHeldCountEl = document.getElementById('myHeldCount');
        const listEl = document.getElementById('selectedSeatsList');
        const totalEl = document.getElementById('provisionalTotalAmount');

        if (st && headerEl) {
            const ranges = computeSeatRowRanges(seats);
            const posterSrc = CineGoAPI.resolvePosterUrl(st.poster_url);
            headerEl.innerHTML = `
                <img src="${e(posterSrc)}" alt="${e(st.movie_title)}" class="summary-poster" onerror="this.onerror=null;this.src='assets/img/no-poster.png';">
                <div>
                    <span class="age-badge is-static age-${e(st.age_rating)}">${e(st.age_rating)}</span>
                    <h2 class="summary-movie-title">${e(st.movie_title)}</h2>
                    <div class="summary-movie-sub">
                        ${e(st.movie_genre)} • ${Number(st.duration_minutes)} phút
                    </div>
                </div>
            `;

            const slotLabelVi = normalizeSlotLabel(st.time_slot_label);
            detailsEl.innerHTML = `
                <div class="summary-meta-row">
                    <span class="summary-meta-label">Phòng chiếu</span>
                    <span class="summary-meta-val">${e(st.room_name)} (${e(st.screen_type)})</span>
                </div>
                <div class="summary-meta-row">
                    <span class="summary-meta-label">Ngày chiếu</span>
                    <span class="summary-meta-val">${e(CineGoAPI.formatDateVi(st.show_date))}</span>
                </div>
                <div class="summary-meta-row">
                    <span class="summary-meta-label">Suất chiếu</span>
                    <span class="summary-meta-val accent">${e(st.start_clock)} – ${e(st.end_clock)}</span>
                </div>
                <div class="summary-meta-row">
                    <span class="summary-meta-label">Khung giờ tính giá</span>
                    <span class="screen-badge">${e(slotLabelVi)}</span>
                </div>
            `;

            tiersEl.innerHTML = `
                <div class="tier-heading">Đơn giá áp dụng (${e(slotLabelVi)}):</div>
                ${ranges.hasStandard || seats.length === 0 ? `
                <div class="tier-row">
                    <div class="tier-row-head">
                        <strong>Ghế thường (${e(ranges.standardLabel)})</strong>
                        <strong>${formatCurrency(st.prices.standard)}</strong>
                    </div>
                    <div class="tier-row-desc">Gần màn hình với mức giá tiết kiệm.</div>
                </div>` : ''}
                ${ranges.hasVip || seats.length === 0 ? `
                <div class="tier-row">
                    <div class="tier-row-head">
                        <strong>Ghế VIP (${e(ranges.vipLabel)})</strong>
                        <strong>${formatCurrency(st.prices.vip)}</strong>
                    </div>
                    <div class="tier-row-desc">Chính giữa tầm mắt khán phòng, góc nhìn thẳng.</div>
                </div>` : ''}
                ${ranges.hasCouple || seats.length === 0 ? `
                <div class="tier-row">
                    <div class="tier-row-head">
                        <strong>Ghế đôi Sweetbox (${e(ranges.coupleLabel)})</strong>
                        <strong>${formatCurrency(st.prices.couple)}</strong>
                    </div>
                    <div class="tier-row-desc">Một ghế đôi cho 2 người ở hàng cuối, giá trên là giá cả ghế.</div>
                </div>` : ''}
            `;
        }

        myHeldCountEl.textContent = String(myHeldSeats.length);
        totalEl.textContent = formatCurrency(totalAmount);

        if (mobileBarSeats) {
            mobileBarSeats.textContent = myHeldSeats.length > 0
                ? `Ghế: ${myHeldSeats.map((s) => s.seat_code).join(', ')}`
                : 'Chưa chọn ghế';
        }
        if (mobileBarTotal) {
            mobileBarTotal.textContent = formatCurrency(totalAmount);
        }

        if (myHeldSeats.length === 0) {
            btnReleaseAll.classList.add('is-hidden');
            btnProceedCheckout.disabled = true;
            if (btnMobileProceedCheckout) btnMobileProceedCheckout.disabled = true;
            listEl.innerHTML = '<div class="selected-empty-note">Chưa có ghế nào được chọn. Mời bạn bấm vào ghế trống trên sơ đồ.</div>';
            return;
        }

        btnReleaseAll.classList.remove('is-hidden');
        btnProceedCheckout.disabled = false;
        if (btnMobileProceedCheckout) btnMobileProceedCheckout.disabled = false;

        listEl.innerHTML = myHeldSeats.map((s) => `
            <div class="selected-seat-item">
                <div>
                    <strong>Ghế ${e(s.seat_code)}</strong>
                    <span class="selected-seat-type">(${e(getSeatTypeName(s.seat_type))})</span>
                </div>
                <div class="selected-seat-right">
                    <span class="selected-seat-price">${formatCurrency(s.price)}</span>
                    <button
                        type="button"
                        class="btn btn-danger btn-sm btn-remove-single-seat"
                        data-seat-id="${Number(s.seat_id)}"
                        title="Bỏ chọn ghế ${e(s.seat_code)}"
                    >✕</button>
                </div>
            </div>
        `).join('');

        listEl.querySelectorAll('.btn-remove-single-seat').forEach((btn) => {
            btn.addEventListener('click', () => {
                const seatId = Number(btn.getAttribute('data-seat-id'));
                sendSeatAction('release', seatId);
            });
        });
    }

    async function handleSeatClick(btn) {
        if (!CineGoAPI.getUser()) {
            showSeatAlert('Để giữ ghế trong 5\u00A0phút, bạn cần đăng nhập tài khoản thành viên. Đang chuyển bạn đến trang đăng nhập và sẽ quay lại đúng suất chiếu này...', 'error');
            setTimeout(() => {
                window.location.href = `login.html?return_url=${currentReturnUrl}`;
            }, 900);
            return;
        }

        const seatId = Number(btn.getAttribute('data-seat-id'));
        const isMine = btn.getAttribute('data-is-mine') === '1';
        const action = isMine ? 'release' : 'hold';
        await sendSeatAction(action, seatId);
    }

    async function sendSeatAction(action, seatId) {
        if (isSubmittingSeatAction) return;
        isSubmittingSeatAction = true;

        const res = await CineGoAPI.request(`seats.php?action=${action}`, {
            method: 'POST',
            body: {
                showtime_id: showtimeId,
                seat_id: seatId
            }
        });

        isSubmittingSeatAction = false;

        if (res.status === 401 || (res.data && res.data.require_login)) {
            await handleSessionExpiredMidBooking(res.message);
            return;
        }

        if (res.data && res.data.seats) {
            detectBackgroundChanges(res.data.seats, false);
            renderAllBookingData(res.data);
        }

        if (!res.success) {
            showSeatAlert(res.message || 'Không thể thực hiện thao tác với ghế này.', 'error');
            return;
        }

        showSeatAlert(res.message, 'success');
    }

    async function handleReleaseAllClick() {
        if (isSubmittingSeatAction) return;
        isSubmittingSeatAction = true;
        btnReleaseAll.disabled = true;
        btnReleaseAll.classList.add('is-loading');

        const res = await CineGoAPI.request('seats.php?action=release_all', {
            method: 'POST',
            body: { showtime_id: showtimeId }
        });

        isSubmittingSeatAction = false;
        btnReleaseAll.disabled = false;
        btnReleaseAll.classList.remove('is-loading');

        if (res.status === 401 || (res.data && res.data.require_login)) {
            await handleSessionExpiredMidBooking(res.message);
            return;
        }

        if (res.data && res.data.seats) {
            detectBackgroundChanges(res.data.seats, false);
            renderAllBookingData(res.data);
        }

        if (res.success) {
            showSeatAlert(res.message, 'success');
        } else {
            showSeatAlert(res.message || 'Không thể bỏ chọn ghế lúc này. Vui lòng thử lại.', 'error');
        }
    }

    function openCheckoutModal(mapData) {
        const st = mapData.showtime;
        const mySeats = mapData.my_held_seats || [];
        modalSnapshotSeatIds = mySeats.map((s) => Number(s.seat_id));

        document.getElementById('modalMovieRoom').textContent =
            `${st.movie_title} — ${st.room_name} (${st.start_clock} • ${CineGoAPI.formatDateVi(st.show_date)})`;
        document.getElementById('modalSeatCodes').textContent =
            mySeats.map((s) => s.seat_code).join(', ');
        document.getElementById('modalTotalAmount').textContent =
            formatCurrency(mapData.my_total_amount || 0);

        const breakdownEl = document.getElementById('modalPriceBreakdown');
        const bd = mapData.price_breakdown || null;
        if (breakdownEl) {
            const hasExtra = bd && (
                Number(bd.service_fee || 0) !== 0 ||
                Number(bd.discount_amount || 0) !== 0 ||
                Number(bd.vat_amount || 0) !== 0
            );
            if (hasExtra) {
                const lines = [`<div style="display:flex;justify-content:space-between;"><span>Tiền vé:</span><span>${formatCurrency(bd.subtotal)}</span></div>`];
                if (Number(bd.service_fee || 0) !== 0) {
                    lines.push(`<div style="display:flex;justify-content:space-between;"><span>Phí dịch vụ:</span><span>+${formatCurrency(bd.service_fee)}</span></div>`);
                }
                if (Number(bd.discount_amount || 0) !== 0) {
                    lines.push(`<div style="display:flex;justify-content:space-between;"><span>Giảm giá:</span><span>-${formatCurrency(bd.discount_amount)}</span></div>`);
                }
                if (Number(bd.vat_amount || 0) !== 0) {
                    lines.push(`<div style="display:flex;justify-content:space-between;"><span>Thuế VAT:</span><span>+${formatCurrency(bd.vat_amount)}</span></div>`);
                }
                breakdownEl.innerHTML = lines.join('');
                breakdownEl.style.display = 'block';
            } else {
                breakdownEl.innerHTML = '';
                breakdownEl.style.display = 'none';
            }
        }

        checkoutModalAlert.className = 'alert-box';
        checkoutModalAlert.textContent = '';

        updateCountdownDisplay();
        checkoutModalOverlay.classList.add('open');
    }

    function closeCheckoutModal() {
        checkoutModalOverlay.classList.remove('open');
    }

    async function handleConfirmSimulatedPayment() {
        if (isSubmittingSeatAction) return;
        isSubmittingSeatAction = true;

        btnConfirmSimulatedPayment.disabled = true;
        btnConfirmSimulatedPayment.classList.add('is-loading');
        btnConfirmSimulatedPayment.textContent = 'Đang xử lý giao dịch...';
        if (btnCloseCheckoutModal) btnCloseCheckoutModal.disabled = true;
        if (btnCancelModal) btnCancelModal.disabled = true;

        const res = await CineGoAPI.request('bookings.php?action=confirm', {
            method: 'POST',
            body: {
                showtime_id: showtimeId,
                payment_method: selectedPaymentMethod,
                seat_ids: modalSnapshotSeatIds
            }
        });

        if (res.status === 401 || (res.data && res.data.require_login)) {
            isSubmittingSeatAction = false;
            btnConfirmSimulatedPayment.disabled = false;
            btnConfirmSimulatedPayment.classList.remove('is-loading');
            btnConfirmSimulatedPayment.textContent = 'Xác nhận đặt vé';
            if (btnCloseCheckoutModal) btnCloseCheckoutModal.disabled = false;
            if (btnCancelModal) btnCancelModal.disabled = false;
            await handleSessionExpiredMidBooking(res.message);
            return;
        }

        if (!res.success) {
            isSubmittingSeatAction = false;
            btnConfirmSimulatedPayment.disabled = false;
            btnConfirmSimulatedPayment.classList.remove('is-loading');
            btnConfirmSimulatedPayment.textContent = 'Xác nhận đặt vé';
            if (btnCloseCheckoutModal) btnCloseCheckoutModal.disabled = false;
            if (btnCancelModal) btnCancelModal.disabled = false;

            const failMsg = res.message || 'Chưa đặt được vé. Mời bạn kiểm tra lại ghế trên sơ đồ.';
            checkoutModalAlert.textContent = failMsg;
            checkoutModalAlert.className = 'alert-box show alert-error';
            showSeatAlert(failMsg, 'error');
            await fetchSeatMap(false);
            if (!checkoutModalOverlay.classList.contains('open') && typeof seatActionAlert.scrollIntoView === 'function') {
                seatActionAlert.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            return;
        }

        // Giữ khóa nút trong lúc chuyển trang sang vé điện tử để tránh bấm đúp gửi trùng request
        const bookingCode = res.data.booking.booking_code;
        const emailSentFlag = res.data.email && res.data.email.sent ? '&mail=1' : '';
        btnConfirmSimulatedPayment.classList.remove('is-loading');
        btnConfirmSimulatedPayment.textContent = 'Đặt vé thành công — đang chuyển trang...';
        checkoutModalAlert.textContent = res.message;
        checkoutModalAlert.className = 'alert-box show alert-success';

        setTimeout(() => {
            window.location.href = `ticket-result.html?code=${encodeURIComponent(bookingCode)}${emailSentFlag}`;
        }, 500);
    }

    function updateCountdownDisplay() {
        const subMinuteHint = document.getElementById('holdSubMinuteHint');
        const isUnderMin = remainingSeconds > 0 && remainingSeconds <= 60;
        const clockStr = formatMmSs(remainingSeconds);

        if (remainingSeconds > 0) {
            const ratio = Math.min(1, Math.max(0, remainingSeconds / Math.max(1, holdDurationSeconds)));
            const angleDeg = Math.round(ratio * 360);
            holdTimerBox.style.setProperty('--hold-angle', `${angleDeg}deg`);
            holdTimerBox.classList.add('active');
            holdTimerBox.classList.toggle('under-minute', isUnderMin);
            holdTimerClock.textContent = clockStr;

            if (mobileBarTimer) {
                mobileBarTimer.textContent = `Còn ${clockStr}`;
                mobileBarTimer.classList.remove('is-hidden');
                mobileBarTimer.classList.toggle('under-minute', isUnderMin);
            }
            if (modalHoldClockBadge) {
                modalHoldClockBadge.textContent = `Giữ ghế: ${clockStr}`;
                modalHoldClockBadge.classList.toggle('under-minute', isUnderMin);
            }

            if (subMinuteHint) {
                if (isUnderMin) {
                    subMinuteHint.textContent =
                        'Còn dưới 1\u00A0phút giữ ghế — nếu chưa kịp xác nhận, ghế sẽ tự mở trống lại để bạn chọn lại sau.';
                    subMinuteHint.classList.add('visible');
                } else {
                    subMinuteHint.textContent = '';
                    subMinuteHint.classList.remove('visible');
                }
            }
        } else {
            holdTimerBox.classList.remove('active', 'under-minute');
            holdTimerClock.textContent = '00:00';
            if (mobileBarTimer) {
                mobileBarTimer.classList.add('is-hidden');
                mobileBarTimer.classList.remove('under-minute');
            }
            if (modalHoldClockBadge) {
                modalHoldClockBadge.textContent = 'Hết giờ giữ';
                modalHoldClockBadge.classList.remove('under-minute');
            }
            if (subMinuteHint) {
                subMinuteHint.textContent = '';
                subMinuteHint.classList.remove('visible');
            }
            if (!isSubmittingSeatAction && checkoutModalOverlay && checkoutModalOverlay.classList.contains('open')) {
                closeCheckoutModal();
            }
        }
    }

    function startCountdownInterval() {
        if (countdownTimerId) clearInterval(countdownTimerId);

        countdownTimerId = setInterval(async () => {
            if (isSubmittingSeatAction) return;
            if (remainingSeconds > 0) {
                remainingSeconds--;
                updateCountdownDisplay();

                if (remainingSeconds === 0 && !isSubmittingSeatAction) {
                    showSeatAlert(
                        'Thời gian giữ ghế 5\u00A0phút đã kết thúc và các ghế đã mở trống trở lại. Nếu vẫn muốn xem suất này, mời bạn bấm chọn lại ghế trên sơ đồ.',
                        'error'
                    );
                    showToast('Đã hết 5\u00A0phút giữ ghế — ghế vừa mở trống trở lại.', true);
                    if (seatActionAlert && typeof seatActionAlert.scrollIntoView === 'function') {
                        seatActionAlert.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    }
                    await fetchSeatMap(false);
                }
            }
        }, 1000);
    }

    function startPollingInterval() {
        if (pollingTimerId) clearInterval(pollingTimerId);

        pollingTimerId = setInterval(() => {
            if (!document.hidden) {
                fetchSeatMap(true);
            }
        }, 3000);
    }

    document.addEventListener('visibilitychange', async () => {
        if (!document.hidden) {
            const syncedUser = await CineGoAPI.syncSession();
            if (guestLoginNotice) {
                guestLoginNotice.classList.toggle('show', !syncedUser);
            }
            await fetchSeatMap(true);
        }
    });

    window.addEventListener('online', () => {
        fetchSeatMap(true);
    });
});
