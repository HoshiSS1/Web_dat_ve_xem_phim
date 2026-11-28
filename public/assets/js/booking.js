/**
 * ============================================================================
 * TÊN FILE: public/assets/js/booking.js
 * MỤC ĐÍCH: Điều khiển toàn bộ tương tác trên trang Sơ đồ ghế (public/booking.html):
 *           - Vẽ sơ đồ ghế có lối đi giữa khán phòng & ghế đôi đúng tỷ lệ.
 *           - Giữ ghế 5 phút, vòng đếm ngược conic-gradient (cảnh báo khi < 60s).
 *           - Polling 3 giây phát hiện ghế đổi trạng thái kèm hiệu ứng nhẹ & Toast.
 *           - Đồng bộ thanh tóm tắt nổi trên Mobile & Hộp thoại Thanh toán Mô phỏng.
 * ============================================================================
 */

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

    // Modal Thanh toán Mô phỏng
    const checkoutModalOverlay = document.getElementById('checkoutModalOverlay');
    const checkoutModalAlert = document.getElementById('checkoutModalAlert');
    const modalHoldClockBadge = document.getElementById('modalHoldClockBadge');
    const simulatedQrBrand = document.getElementById('simulatedQrBrand');
    const simulatedQrCaption = document.getElementById('simulatedQrCaption');
    const btnCloseCheckoutModal = document.getElementById('btnCloseCheckoutModal');
    const btnCancelModal = document.getElementById('btnCancelModal');
    const btnConfirmSimulatedPayment = document.getElementById('btnConfirmSimulatedPayment');
    const paymentMethodSelector = document.getElementById('paymentMethodSelector');

    let remainingSeconds = 0;
    let holdDurationSeconds = 300;
    let countdownTimerId = null;
    let pollingTimerId = null;
    let isSubmittingSeatAction = false;
    let latestMapData = null;
    let selectedPaymentMethod = 'SIMULATED_QR';
    let modalSnapshotSeatIds = [];
    let wasPollingOffline = false;
    let dismissedOrphanCode = '';
    const prevSeatStateMap = new Map();

    if (!showtimeId || showtimeId <= 0) {
        seatRowsContainer.innerHTML = `
            <div class="empty-state">
                Không tìm thấy mã suất chiếu hợp lệ trên đường dẫn.
                <div class="empty-state-actions">
                    <a href="index.html" class="btn btn-primary btn-sm">Quay về Trang chủ</a>
                </div>
            </div>
        `;
        return;
    }

    const currentUser = await CineGoAPI.syncSession();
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
            const ok = window.confirm(
                `Bạn đang giữ tạm ${heldCount} ghế ở suất chiếu này.\n\n` +
                `Chuyển sang suất chiếu khác và trả lại các ghế đang giữ ngay bây giờ?`
            );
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
            showSeatAlert('Chưa có ghế nào đang được giữ cho đơn này. Mời bạn bấm chọn ít nhất 1 ghế trống trên sơ đồ để tiếp tục.', 'error');
            return;
        }
        openCheckoutModal(latestMapData);
    }

    btnProceedCheckout.addEventListener('click', triggerOpenCheckout);
    if (btnMobileProceedCheckout) {
        btnMobileProceedCheckout.addEventListener('click', triggerOpenCheckout);
    }

    if (btnCloseCheckoutModal) {
        btnCloseCheckoutModal.addEventListener('click', closeCheckoutModal);
    }
    if (btnCancelModal) {
        btnCancelModal.addEventListener('click', closeCheckoutModal);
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

    function selectPaymentMethodOption(opt) {
        if (!paymentMethodSelector || !opt) return;
        paymentMethodSelector.querySelectorAll('.payment-method-option').forEach((el) => {
            el.classList.remove('active');
            el.setAttribute('aria-checked', 'false');
        });
        opt.classList.add('active');
        opt.setAttribute('aria-checked', 'true');
        selectedPaymentMethod = opt.getAttribute('data-method') || 'SIMULATED_QR';

        if (simulatedQrBrand && simulatedQrCaption) {
            if (selectedPaymentMethod === 'SIMULATED_MOMO') {
                simulatedQrBrand.textContent = 'CINEGO • VÍ MOMO MÔ PHỎNG';
                simulatedQrCaption.textContent = 'Mã Ví MoMo giả lập — Bấm xác nhận bên dưới';
            } else if (selectedPaymentMethod === 'SIMULATED_ATM') {
                simulatedQrBrand.textContent = 'CINEGO • CỔNG ATM NỘI ĐỊA';
                simulatedQrCaption.textContent = 'Giao dịch thẻ nội địa giả lập — Không trừ tiền thật';
            } else {
                simulatedQrBrand.textContent = 'CINEGO • VIETQR MÔ PHỎNG';
                simulatedQrCaption.textContent = 'Mã QR Mô Phỏng — Không cần quét thật';
            }
        }
    }

    if (paymentMethodSelector) {
        paymentMethodSelector.querySelectorAll('.payment-method-option').forEach((opt) => {
            opt.addEventListener('click', () => selectPaymentMethodOption(opt));
            opt.addEventListener('keydown', (ev) => {
                if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    selectPaymentMethodOption(opt);
                }
            });
        });
    }

    if (btnConfirmSimulatedPayment) {
        btnConfirmSimulatedPayment.addEventListener('click', handleConfirmSimulatedPayment);
    }

    function formatCurrency(amount) {
        return Number(amount || 0).toLocaleString('vi-VN') + ' đ';
    }

    function formatMmSs(totalSec) {
        const sec = Math.max(0, Math.floor(totalSec));
        const minutes = String(Math.floor(sec / 60)).padStart(2, '0');
        const seconds = String(sec % 60).padStart(2, '0');
        return `${minutes}:${seconds}`;
    }

    function getSeatTypeName(seatType) {
        if (seatType === 'vip') return 'Ghế VIP';
        if (seatType === 'couple') return 'Ghế Đôi cho 2 người';
        return 'Ghế Thường';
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
        if (isBackgroundPoll && isSubmittingSeatAction) {
            return;
        }

        const pollingWrap = pollingStatusText ? pollingStatusText.closest('.polling-indicator') : null;
        const res = await CineGoAPI.request(`seats.php?action=map&showtime_id=${showtimeId}`);
        if (!res.success) {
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
                        titleTip = `Ghế ${seat.seat_code} bạn đang giữ (Nhấn để bỏ chọn)`;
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
            /* === [PHẦN 4 - IDEA #1: GÓC NHÌN TỪ GHẾ & GỢI Ý GHẾ LẺ] START === */
            btn.addEventListener('mouseenter', () => updateSeatViewfinder(btn.getAttribute('data-seat-code')));
            btn.addEventListener('focus', () => updateSeatViewfinder(btn.getAttribute('data-seat-code')));
            /* === [PHẦN 4 - IDEA #1] END === */
        });

        /* === [PHẦN 4 - IDEA #1: KHỞI TẠO GÓC NHÌN & KIỂM TRA GHẾ LẺ] START === */
        if (seatRowsContainer && !seatRowsContainer.dataset.vfLeaveBound) {
            seatRowsContainer.dataset.vfLeaveBound = '1';
            seatRowsContainer.addEventListener('mouseleave', () => updateSeatViewfinder(null));
        }
        updateSeatViewfinder(null);
        updateOrphanSeatHint(seats);
        /* === [PHẦN 4 - IDEA #1] END === */
    }

    /* ========================================================================
     * === [PHẦN 4 - IDEA #1: GÓC NHÌN KHÁN PHÒNG & NHẮC NHẸ GHẾ LẺ] START ===
     * Có thể tắt nhanh bằng: window.CINEGO_DISABLE_IDEA_1 = true
     * ======================================================================== */
    function updateSeatViewfinder(previewSeatCode) {
        const barEl = document.getElementById('seatViewfinderBar');
        if (!barEl) return;
        if (window.CINEGO_DISABLE_IDEA_1 || !latestMapData || !Array.isArray(latestMapData.seats)) {
            barEl.classList.remove('visible');
            return;
        }

        const seats = latestMapData.seats;
        const myHeld = latestMapData.my_held_seats || [];
        const targetCode = previewSeatCode || (myHeld.length > 0 ? myHeld[myHeld.length - 1].seat_code : '');

        if (!targetCode) {
            barEl.innerHTML = `
                <span class="vf-idle-prompt vf-desktop-only">
                    Rê chuột, nhấn Tab hoặc chạm vào một ghế bất kỳ để xem mô phỏng góc nhìn tương đối tới màn hình.
                </span>
                <span class="vf-idle-prompt vf-mobile-only">
                    Chạm vào ghế bất kỳ để xem góc nhìn tới màn hình
                </span>
            `;
            barEl.classList.add('visible', 'is-idle');
            return;
        }

        const seatObj = seats.find((s) => s.seat_code === targetCode);
        if (!seatObj) return;

        const rowLetters = [];
        let maxCol = 1;
        seats.forEach((s) => {
            if (!rowLetters.includes(s.seat_row)) rowLetters.push(s.seat_row);
            if (s.seat_col > maxCol) maxCol = s.seat_col;
        });

        const totalRows = Math.max(1, rowLetters.length);
        const rowNum = Math.max(1, rowLetters.indexOf(seatObj.seat_row) + 1);
        const normY = totalRows === 1 ? 0.5 : (rowNum - 1) / (totalRows - 1);
        const normX = maxCol <= 1 ? 0 : (((seatObj.seat_col - 1) / (maxCol - 1)) * 2 - 1);

        let distanceLabel = 'Trung tâm tầm mắt';
        if (normY < 0.28) distanceLabel = 'Gần màn hình (Góc ngước nhẹ)';
        else if (normY > 0.78) distanceLabel = 'Cuối khán phòng (Bao quát toàn cảnh)';

        let axisLabel = 'Trục nhìn chính diện';
        const absX = Math.abs(normX);
        if (absX > 0.55) {
            axisLabel = normX < 0 ? 'Góc nghiêng cánh trái' : 'Góc nghiêng cánh phải';
        } else if (absX > 0.22) {
            axisLabel = normX < 0 ? 'Hơi chếch trái trung tâm' : 'Hơi chếch phải trung tâm';
        }

        // Tọa độ ghế & chùm tia nhìn thực tế trên khung SVG 96x40
        const seatSvgX = Math.round(48 + normX * 34);
        const seatSvgY = Math.round(14 + normY * 22);
        const rotYDeg = Math.round(-normX * 18);

        barEl.classList.remove('is-idle');
        barEl.classList.add('visible');
        barEl.innerHTML = `
            <div class="vf-Diagram" aria-hidden="true">
                <svg width="96" height="40" viewBox="0 0 96 40">
                    <polygon points="18,6 78,6 ${seatSvgX},${seatSvgY}" fill="rgba(245, 158, 11, 0.16)" />
                    <path d="M 16 7 Q 48 3 80 7" fill="none" stroke="#f8fafc" stroke-width="2.4" stroke-linecap="round"
                          style="transform-origin: 48px 6px; transform: perspective(90px) rotateY(${rotYDeg}deg);" />
                    <circle cx="${seatSvgX}" cy="${seatSvgY}" r="3.6" fill="#10b981" stroke="#ffffff" stroke-width="1.2" />
                </svg>
            </div>
            <div class="vf-meta">
                <div class="vf-title vf-desktop-only">
                    <strong>Ghế ${e(seatObj.seat_code)}</strong>
                    <span class="vf-badge">${e(getSeatTypeName(seatObj.seat_type))} • Hàng ${rowNum}/${totalRows}</span>
                </div>
                <div class="vf-desc vf-desktop-only">${distanceLabel} • ${axisLabel}</div>
                <div class="vf-mobile-summary vf-mobile-only">
                    <strong>Ghế ${e(seatObj.seat_code)}</strong> • Hàng ${rowNum}/${totalRows}
                </div>
            </div>
        `;
    }

    function updateOrphanSeatHint(seats) {
        const hintEl = document.getElementById('orphanSeatHintBox');
        if (!hintEl) return;
        if (window.CINEGO_DISABLE_IDEA_1 || !seats || seats.length === 0) {
            hintEl.classList.remove('visible');
            hintEl.textContent = '';
            return;
        }

        const rowsMap = new Map();
        seats.forEach((s) => {
            if (!rowsMap.has(s.seat_row)) rowsMap.set(s.seat_row, []);
            rowsMap.get(s.seat_row).push(s);
        });

        let orphanCode = null;
        rowsMap.forEach((rowSeats) => {
            if (orphanCode) return;
            const hasMineInRow = rowSeats.some((s) => s.is_mine);
            if (!hasMineInRow) return;

            const splitIdx = rowSeats.length >= 6 ? Math.floor(rowSeats.length / 2) : rowSeats.length;
            const blocks = rowSeats.length >= 6
                ? [rowSeats.slice(0, splitIdx), rowSeats.slice(splitIdx)]
                : [rowSeats];

            for (const block of blocks) {
                for (let i = 0; i < block.length; i++) {
                    if (block[i].status !== 'available') continue;
                    const leftOccupied = (i === 0) || (block[i - 1].status !== 'available');
                    const rightOccupied = (i === block.length - 1) || (block[i + 1].status !== 'available');
                    const touchesMine = (i > 0 && block[i - 1].is_mine) || (i < block.length - 1 && block[i + 1].is_mine);
                    if (leftOccupied && rightOccupied && touchesMine) {
                        orphanCode = block[i].seat_code;
                        break;
                    }
                }
                if (orphanCode) break;
            }
        });

        if (!orphanCode) {
            dismissedOrphanCode = '';
            hintEl.classList.remove('visible');
            hintEl.textContent = '';
            return;
        }

        if (dismissedOrphanCode === orphanCode) {
            hintEl.classList.remove('visible');
            return;
        }

        hintEl.innerHTML = `
            <span class="orphan-hint-text">Còn lẻ ghế <strong>${e(orphanCode)}</strong> cạnh bạn</span>
            <button type="button" class="orphan-hint-close" id="btnCloseOrphanHint" aria-label="Đóng gợi ý ghế lẻ">✕</button>
        `;
        hintEl.classList.add('visible');

        const btnCloseOrphan = document.getElementById('btnCloseOrphanHint');
        if (btnCloseOrphan) {
            btnCloseOrphan.addEventListener('click', () => {
                dismissedOrphanCode = orphanCode;
                hintEl.classList.remove('visible');
            });
        }
    }
    /* === [PHẦN 4 - IDEA #1] END === */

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
            headerEl.innerHTML = `
                <img src="${e(st.poster_url)}" alt="${e(st.movie_title)}" class="summary-poster" onerror="this.onerror=null;this.src='assets/img/no-poster.png';">
                <div>
                    <span class="age-badge is-static age-${e(st.age_rating)}">${e(st.age_rating)}</span>
                    <h2 class="summary-movie-title">${e(st.movie_title)}</h2>
                    <div class="summary-movie-sub">
                        ${e(st.movie_genre)} • ${Number(st.duration_minutes)} phút
                    </div>
                </div>
            `;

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
                    <span class="summary-meta-val gold">${e(st.start_clock)} ~ ${e(st.end_clock)}</span>
                </div>
                <div class="summary-meta-row">
                    <span class="summary-meta-label">Khung giờ tính giá</span>
                    <span class="screen-badge">${e(st.time_slot_label)}</span>
                </div>
            `;

            tiersEl.innerHTML = `
                <div class="tier-heading">Đơn giá áp dụng (${e(st.time_slot_label)}):</div>
                ${ranges.hasStandard || seats.length === 0 ? `
                <div class="tier-row">
                    <div class="tier-row-head">
                        <strong>Ghế Thường (${e(ranges.standardLabel)})</strong>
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
                        <strong>Ghế Đôi Sweetbox (${e(ranges.coupleLabel)})</strong>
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
            showSeatAlert('Để giữ ghế trong 5 phút, bạn cần đăng nhập tài khoản Thành viên. Đang chuyển bạn đến trang đăng nhập và sẽ quay lại đúng suất chiếu này...', 'error');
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

        const res = await CineGoAPI.request('bookings.php?action=confirm', {
            method: 'POST',
            body: {
                showtime_id: showtimeId,
                payment_method: selectedPaymentMethod,
                seat_ids: modalSnapshotSeatIds
            }
        });

        isSubmittingSeatAction = false;
        btnConfirmSimulatedPayment.disabled = false;
        btnConfirmSimulatedPayment.classList.remove('is-loading');
        btnConfirmSimulatedPayment.textContent = 'Xác nhận đặt vé (Mô phỏng)';

        if (res.status === 401 || (res.data && res.data.require_login)) {
            await handleSessionExpiredMidBooking(res.message);
            return;
        }

        if (!res.success) {
            const failMsg = res.message || 'Chưa đặt được vé. Mời bạn kiểm tra lại ghế trên sơ đồ.';
            checkoutModalAlert.textContent = failMsg;
            checkoutModalAlert.className = 'alert-box show alert-error';
            // Hộp thoại có thể tự đóng khi hết giờ giữ ghế, nên giữ lại thông báo lỗi ngay trên trang
            showSeatAlert(failMsg, 'error');
            await fetchSeatMap(false);
            if (!checkoutModalOverlay.classList.contains('open') && typeof seatActionAlert.scrollIntoView === 'function') {
                seatActionAlert.scrollIntoView({ behavior: 'smooth', block: 'center' });
            }
            return;
        }

        const bookingCode = res.data.booking.booking_code;
        checkoutModalAlert.textContent = res.message;
        checkoutModalAlert.className = 'alert-box show alert-success';

        setTimeout(() => {
            window.location.href = `ticket-result.html?code=${encodeURIComponent(bookingCode)}`;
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
                        'Còn dưới 1 phút giữ chỗ — nếu chưa kịp xác nhận, ghế sẽ tự mở trống lại để bạn chọn lại sau.';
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
            if (checkoutModalOverlay && checkoutModalOverlay.classList.contains('open')) {
                closeCheckoutModal();
            }
        }
    }

    function startCountdownInterval() {
        if (countdownTimerId) clearInterval(countdownTimerId);

        countdownTimerId = setInterval(async () => {
            if (remainingSeconds > 0) {
                remainingSeconds--;
                updateCountdownDisplay();

                if (remainingSeconds === 0) {
                    showSeatAlert(
                        'Thời gian giữ ghế 5 phút đã kết thúc và các ghế đã mở trống trở lại. Nếu vẫn muốn xem suất này, mời bạn bấm chọn lại ghế trên sơ đồ.',
                        'error'
                    );
                    showToast('Đã hết 5 phút giữ chỗ — ghế vừa mở trống trở lại.', true);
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


/* ============================================================================
 * === [NÂNG CẤP ĐỒ ÁN - Ý TƯỞNG 2: BẢNG KIỂM TRA KỸ THUẬT HỘI ĐỒNG] START ===
 * Cờ tắt nhanh: gán window.CINEGO_DISABLE_IDEA_2 = true trước khi tải trang
 * hoặc gọi window.CineGoToggleIdea2(true) trên Console để tắt hoàn toàn.
 * Không can thiệp vào logic giữ ghế / thanh toán — chỉ quan sát phản hồi seats.php.
 * ============================================================================ */
(() => {
    function applyIdea2DisabledState() {
        document.documentElement.classList.add('cinego-disable-idea-2');
        const btn = document.getElementById('btnToggleJuryInspector');
        const drawer = document.getElementById('juryTechDrawer');
        const backdrop = document.getElementById('juryDrawerBackdrop');
        if (btn) {
            btn.classList.add('is-hidden');
            btn.setAttribute('aria-expanded', 'false');
        }
        if (drawer) drawer.classList.add('is-hidden');
        if (backdrop) backdrop.classList.add('is-hidden');
    }

    window.CineGoToggleIdea2 = function (disable) {
        window.CINEGO_DISABLE_IDEA_2 = Boolean(disable);
        if (window.CINEGO_DISABLE_IDEA_2) {
            applyIdea2DisabledState();
        } else {
            document.documentElement.classList.remove('cinego-disable-idea-2');
            const btn = document.getElementById('btnToggleJuryInspector');
            if (btn) btn.classList.remove('is-hidden');
        }
    };

    if (window.CINEGO_DISABLE_IDEA_2) {
        applyIdea2DisabledState();
        document.addEventListener('DOMContentLoaded', applyIdea2DisabledState);
        return;
    }

    const inspectorState = {
        isOpen: false,
        syncCount: 0,
        lastSyncClock: '',
        lastLatencyMs: 0,
        holdTtlSec: 300,
        counts: null,
        totalSeats: 0,
        roomName: '',
        lastError: '',
        hasInitialSnapshot: false,
        seatIdToCode: new Map(),
        prevSeatSnapshot: new Map(),
        logs: []
    };

    function formatClockHms(d = new Date()) {
        const hh = String(d.getHours()).padStart(2, '0');
        const mm = String(d.getMinutes()).padStart(2, '0');
        const ss = String(d.getSeconds()).padStart(2, '0');
        return `${hh}:${mm}:${ss}`;
    }

    function describeSeatState(status, isMine) {
        if (status === 'booked') return 'Đã đặt';
        if (status === 'held') return isMine ? 'Đang giữ (bạn)' : 'Đang giữ (khách khác)';
        return 'Trống';
    }

    function pushLogEntry(kind, badge, text, clockStr = formatClockHms()) {
        inspectorState.logs.unshift({
            time: clockStr,
            kind,
            badge,
            text
        });
        if (inspectorState.logs.length > 60) {
            inspectorState.logs.length = 60;
        }
        renderInspectorLogs();
    }

    function renderInspectorMetrics() {
        const banner = document.getElementById('jurySyncStatusBanner');
        const stateLabel = document.getElementById('jurySyncStateLabel');
        const elAvail = document.getElementById('juryCountAvailable');
        const elSubAvail = document.getElementById('jurySubAvailable');
        const elHeld = document.getElementById('juryCountHeld');
        const elSubHeld = document.getElementById('jurySubHeld');
        const elBooked = document.getElementById('juryCountBooked');
        const elSubBooked = document.getElementById('jurySubBooked');
        const elLastClock = document.getElementById('juryLastSyncClock');
        const elPollingSpec = document.getElementById('juryPollingSpec');
        const elLatency = document.getElementById('juryLatencyAndCount');

        if (!banner || !stateLabel) return;

        if (inspectorState.lastError) {
            banner.className = 'jury-sync-banner is-error';
            stateLabel.textContent = inspectorState.lastError;
        } else if (document.hidden) {
            banner.className = 'jury-sync-banner is-paused';
            stateLabel.textContent = 'Đang tạm dừng polling 3s vì tab trình duyệt đang ẩn.';
        } else if (inspectorState.hasInitialSnapshot) {
            banner.className = 'jury-sync-banner is-active';
            stateLabel.textContent = `Đang đồng bộ trực tiếp từ seats.php (${inspectorState.roomName || 'Phòng chiếu'})`;
        } else {
            banner.className = 'jury-sync-banner is-loading';
            stateLabel.textContent = 'Đang chờ phản hồi đầu tiên từ api/seats.php...';
        }

        if (inspectorState.counts) {
            const c = inspectorState.counts;
            const heldTotal = c.held_me + c.held_other;
            if (elAvail) elAvail.textContent = String(c.available);
            if (elSubAvail) elSubAvail.textContent = `/${inspectorState.totalSeats} ghế phòng`;
            if (elHeld) elHeld.textContent = String(heldTotal);
            if (elSubHeld) elSubHeld.textContent = `Bạn: ${c.held_me} • Khác: ${c.held_other}`;
            if (elBooked) elBooked.textContent = String(c.booked);
            if (elSubBooked) elSubBooked.textContent = `Khóa giữ: ${inspectorState.holdTtlSec}s`;
        }

        if (elLastClock) {
            elLastClock.textContent = inspectorState.lastSyncClock || 'Chưa có';
        }
        if (elPollingSpec) {
            elPollingSpec.textContent = document.hidden
                ? 'Tạm dừng (tự nối lại khi mở tab)'
                : '3 giây/lần (GET seats.php?action=map)';
        }
        if (elLatency) {
            elLatency.textContent = inspectorState.syncCount > 0
                ? `${inspectorState.lastLatencyMs} ms • ${inspectorState.syncCount} lượt`
                : '— • 0 lượt';
        }
    }

    function renderInspectorLogs() {
        const logContainer = document.getElementById('juryEventLogList');
        if (!logContainer) return;
        const e = CineGoAPI.escapeHtml;

        if (inspectorState.logs.length === 0) {
            logContainer.innerHTML = `
                <div class="jury-log-empty">
                    Nhật ký đang trống. Hãy chọn/bỏ chọn một ghế trên sơ đồ hoặc chờ chu kỳ đồng bộ 3 giây tiếp theo.
                </div>
            `;
            return;
        }

        logContainer.innerHTML = inspectorState.logs.map((item) => `
            <div class="jury-log-item kind-${e(item.kind)}">
                <div class="jury-log-meta">
                    <span class="jury-log-time">${e(item.time)}</span>
                    <span class="jury-log-badge">${e(item.badge)}</span>
                </div>
                <div>${e(item.text)}</div>
            </div>
        `).join('');
    }

    function ingestSeatMapPayload(mapData, sourceAction, latencyMs, clockStr) {
        if (!mapData || !Array.isArray(mapData.seats)) return 0;

        inspectorState.syncCount += 1;
        inspectorState.lastSyncClock = clockStr;
        inspectorState.lastLatencyMs = latencyMs;
        inspectorState.lastError = '';
        inspectorState.holdTtlSec = Number(mapData.hold_duration_seconds || 300);
        inspectorState.totalSeats = mapData.seats.length;
        inspectorState.roomName = (mapData.showtime && mapData.showtime.room_name) ? mapData.showtime.room_name : '';

        let cAvail = 0;
        let cHeldMe = 0;
        let cHeldOther = 0;
        let cBooked = 0;

        mapData.seats.forEach((s) => {
            inspectorState.seatIdToCode.set(Number(s.seat_id), String(s.seat_code));
            if (s.status === 'booked') cBooked++;
            else if (s.status === 'held') {
                if (s.is_mine) cHeldMe++;
                else cHeldOther++;
            } else cAvail++;
        });

        inspectorState.counts = {
            available: mapData.counts && typeof mapData.counts.available === 'number' ? mapData.counts.available : cAvail,
            held_me: mapData.counts && typeof mapData.counts.held_me === 'number' ? mapData.counts.held_me : cHeldMe,
            held_other: mapData.counts && typeof mapData.counts.held_other === 'number' ? mapData.counts.held_other : cHeldOther,
            booked: mapData.counts && typeof mapData.counts.booked === 'number' ? mapData.counts.booked : cBooked
        };

        let transitionsCount = 0;

        if (!inspectorState.hasInitialSnapshot) {
            mapData.seats.forEach((s) => {
                inspectorState.prevSeatSnapshot.set(Number(s.seat_id), {
                    status: s.status,
                    isMine: Boolean(s.is_mine),
                    code: String(s.seat_code)
                });
            });
            inspectorState.hasInitialSnapshot = true;
            pushLogEntry(
                'release',
                'KHỞI TẠO',
                `Đồng bộ sơ đồ (${inspectorState.totalSeats} ghế): ${inspectorState.counts.available} trống, ${inspectorState.counts.held_me + inspectorState.counts.held_other} đang giữ, ${inspectorState.counts.booked} đã đặt (${latencyMs} ms).`,
                clockStr
            );
        } else {
            mapData.seats.forEach((s) => {
                const id = Number(s.seat_id);
                const prev = inspectorState.prevSeatSnapshot.get(id);
                const nextStatus = s.status;
                const nextMine = Boolean(s.is_mine);

                if (prev && (prev.status !== nextStatus || prev.isMine !== nextMine)) {
                    transitionsCount++;
                    const fromLabel = describeSeatState(prev.status, prev.isMine);
                    const toLabel = describeSeatState(nextStatus, nextMine);

                    let kind = 'release';
                    let badge = sourceAction === 'map' ? 'POLL 3S' : 'CẬP NHẬT';
                    if (nextStatus === 'booked') {
                        kind = 'booked';
                        badge = 'ĐÃ ĐẶT';
                    } else if (nextStatus === 'held' && nextMine) {
                        kind = 'hold-me';
                        badge = 'GIỮ 5 PHÚT';
                    } else if (nextStatus === 'held' && !nextMine) {
                        kind = 'hold-other';
                        badge = 'KHÁCH KHÁC GIỮ';
                    } else if (nextStatus === 'available') {
                        kind = 'release';
                        badge = 'MỞ TRỐNG';
                    }

                    pushLogEntry(
                        kind,
                        badge,
                        `Ghế ${s.seat_code}: ${fromLabel} → ${toLabel}`,
                        clockStr
                    );
                }

                inspectorState.prevSeatSnapshot.set(id, {
                    status: nextStatus,
                    isMine: nextMine,
                    code: String(s.seat_code)
                });
            });
        }

        renderInspectorMetrics();
        return transitionsCount;
    }

    // Bọc thụ động CineGoAPI.request ngay trước DOMContentLoaded để ghi nhận từ lần tải sơ đồ đầu tiên
    if (typeof CineGoAPI !== 'undefined' && typeof CineGoAPI.request === 'function') {
        const origRequest = CineGoAPI.request;
        CineGoAPI.request = async function (endpoint, options = {}) {
            const ep = String(endpoint || '');
            const isSeatsCall = ep.startsWith('seats.php');
            const isBookingConfirm = ep.startsWith('bookings.php') && ep.includes('action=confirm');

            if (window.CINEGO_DISABLE_IDEA_2 || (!isSeatsCall && !isBookingConfirm)) {
                return origRequest.call(this, endpoint, options);
            }

            const t0 = performance.now();
            const res = await origRequest.call(this, endpoint, options);
            const latencyMs = Math.max(1, Math.round(performance.now() - t0));
            const clockStr = formatClockHms(new Date());

            if (isSeatsCall) {
                const actionMatch = ep.match(/action=([a-z_]+)/i);
                const actionName = actionMatch ? actionMatch[1].toLowerCase() : 'map';
                const reqSeatId = options && options.body && options.body.seat_id ? Number(options.body.seat_id) : 0;
                const reqSeatCode = reqSeatId
                    ? (inspectorState.seatIdToCode.get(reqSeatId) || `#${reqSeatId}`)
                    : '';

                if (!res.success && res.status === 409) {
                    pushLogEntry(
                        'conflict',
                        'HTTP 409 CONFLICT',
                        `Từ chối chọn ghế ${reqSeatCode ? reqSeatCode + ': ' : ''}${res.message || 'Ghế đang được người khác giữ hoặc đã đặt.'}`,
                        clockStr
                    );
                } else if (!res.success && (actionName === 'hold' || actionName === 'release')) {
                    pushLogEntry(
                        'error',
                        `HTTP ${res.status || 400}`,
                        `Thao tác ghế ${reqSeatCode ? reqSeatCode + ' ' : ''}không thành công: ${res.message || 'Lỗi yêu cầu.'}`,
                        clockStr
                    );
                } else if (!res.success && actionName === 'map') {
                    inspectorState.lastError = `Lỗi đồng bộ (${res.status || 'Mạng'}): ${res.message || 'Không phản hồi'}`;
                    pushLogEntry(
                        'error',
                        `LỖI ${res.status || 'NET'}`,
                        res.message || 'Không thể kết nối tới api/seats.php.',
                        clockStr
                    );
                    renderInspectorMetrics();
                }

                if (res.data && Array.isArray(res.data.seats)) {
                    const changed = ingestSeatMapPayload(res.data, actionName, latencyMs, clockStr);
                    if (options._manualJurySync && changed === 0 && res.success) {
                        pushLogEntry(
                            'release',
                            'ĐỒNG BỘ TAY',
                            `Kiểm tra tức thì thành công (${latencyMs} ms) — không có ghế đổi trạng thái.`,
                            clockStr
                        );
                    }
                }
            } else if (isBookingConfirm) {
                if (!res.success && res.status === 409) {
                    pushLogEntry(
                        'conflict',
                        'HTTP 409 CONFLICT',
                        `Từ chối chốt vé: ${res.message || 'Ghế giữ tạm đã hết hạn hoặc thay đổi.'}`,
                        clockStr
                    );
                } else if (res.success) {
                    const code = res.data && res.data.booking_code ? ` (${res.data.booking_code})` : '';
                    pushLogEntry(
                        'booked',
                        'HTTP 201 CHỐT VÉ',
                        `Giao dịch xác nhận đặt vé thành công${code} trong ${latencyMs} ms.`,
                        clockStr
                    );
                }
            }

            return res;
        };
    }

    document.addEventListener('DOMContentLoaded', () => {
        if (window.CINEGO_DISABLE_IDEA_2) {
            applyIdea2DisabledState();
            return;
        }
        if ((document.body.getAttribute('data-page') || '') !== 'booking') return;

        const btnToggle = document.getElementById('btnToggleJuryInspector');
        const btnClose = document.getElementById('btnCloseJuryDrawer');
        const drawer = document.getElementById('juryTechDrawer');
        const backdrop = document.getElementById('juryDrawerBackdrop');
        const btnSyncNow = document.getElementById('btnJurySyncNow');
        const btnClearLog = document.getElementById('btnJuryClearLog');

        if (!btnToggle || !drawer) return;

        const showtimeId = Number(new URLSearchParams(window.location.search).get('showtime_id') || 0);

        function setDrawerOpen(open) {
            inspectorState.isOpen = Boolean(open);
            drawer.classList.toggle('is-hidden', !inspectorState.isOpen);
            if (backdrop) {
                backdrop.classList.toggle('is-hidden', !inspectorState.isOpen);
            }
            btnToggle.setAttribute('aria-expanded', inspectorState.isOpen ? 'true' : 'false');
            if (inspectorState.isOpen) {
                renderInspectorMetrics();
                renderInspectorLogs();
            }
        }

        btnToggle.addEventListener('click', () => {
            setDrawerOpen(!inspectorState.isOpen);
        });

        if (btnClose) {
            btnClose.addEventListener('click', () => {
                setDrawerOpen(false);
                btnToggle.focus();
            });
        }

        if (backdrop) {
            backdrop.addEventListener('click', () => {
                setDrawerOpen(false);
            });
        }

        document.addEventListener('keydown', (ev) => {
            if (ev.key === 'Escape' && inspectorState.isOpen) {
                const checkoutModal = document.getElementById('checkoutModalOverlay');
                if (checkoutModal && checkoutModal.classList.contains('open')) return;
                setDrawerOpen(false);
                btnToggle.focus();
            }
        });

        if (btnClearLog) {
            btnClearLog.addEventListener('click', () => {
                inspectorState.logs = [];
                renderInspectorLogs();
            });
        }

        if (btnSyncNow && showtimeId > 0) {
            btnSyncNow.addEventListener('click', async () => {
                btnSyncNow.disabled = true;
                try {
                    await CineGoAPI.request(`seats.php?action=map&showtime_id=${showtimeId}`, {
                        method: 'GET',
                        _manualJurySync: true
                    });
                } finally {
                    btnSyncNow.disabled = false;
                }
            });
        }

        document.addEventListener('visibilitychange', () => {
            renderInspectorMetrics();
        });

        renderInspectorMetrics();
        renderInspectorLogs();
    });
})();
/* === [NÂNG CẤP ĐỒ ÁN - Ý TƯỞNG 2] END === */
