/**
 * ============================================================================
 * TÊN FILE: public/assets/js/profile.js
 * MỤC ĐÍCH: Điều khiển trang Hồ sơ cá nhân (public/profile.html):
 *           1. Chưa đăng nhập -> chuyển hướng login.html?return_url=profile.html.
 *           2. Avatar lấy 2 chữ cái đầu của họ và tên (VD: "Nguyễn Minh Hưng" -> "NH").
 *           3. Thống kê vé rõ ràng: "X đơn • Y còn hiệu lực • Z đã hủy".
 *           4. Nếu là Admin -> hiện nút "Vào trang Quản trị".
 *           5. Nút Hiện/Ẩn mật khẩu, thông báo ngay dưới từng form, giữ focus khi lỗi.
 * ============================================================================
 */

document.addEventListener('DOMContentLoaded', async () => {
    const stateBox = document.getElementById('profileStateBox');
    const contentGrid = document.getElementById('profileContentGrid');
    const infoAlert = document.getElementById('profileInfoAlert');
    const pwdAlert = document.getElementById('profilePasswordAlert');
    const updateForm = document.getElementById('profileUpdateForm');
    const passwordForm = document.getElementById('profilePasswordForm');

    const EYE_OPEN_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg>';
    const EYE_OFF_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"></path><line x1="1" y1="1" x2="23" y2="23"></line></svg>';

    const currentUser = await CineGoAPI.syncSession();
    if (!currentUser) {
        window.location.href = 'login.html?return_url=' + encodeURIComponent('profile.html');
        return;
    }

    // Gắn sự kiện nút Hiện/Ẩn cho các ô mật khẩu
    document.querySelectorAll('.pwd-toggle-btn').forEach((btn) => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-target');
            const inputEl = targetId ? document.getElementById(targetId) : null;
            if (!inputEl) return;
            const willShow = inputEl.type === 'password';
            inputEl.type = willShow ? 'text' : 'password';
            btn.innerHTML = willShow ? EYE_OFF_SVG : EYE_OPEN_SVG;
            btn.setAttribute('aria-label', willShow ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
            btn.setAttribute('title', willShow ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
        });
    });

    function setBanner(el, message, type = 'success') {
        if (!el) return;
        if (!message) {
            el.textContent = '';
            el.className = 'alert-box profile-form-feedback';
            return;
        }
        el.textContent = message;
        el.className = `alert-box profile-form-feedback show ${type === 'success' ? 'alert-success' : 'alert-error'}`;
    }

    function clearFormErrors(formEl) {
        if (!formEl) return;
        formEl.querySelectorAll('.field-error').forEach((errEl) => {
            errEl.textContent = '';
            errEl.classList.remove('visible');
        });
        formEl.querySelectorAll('.form-control').forEach((inp) => {
            inp.classList.remove('is-invalid');
        });
    }

    function setFieldError(prefix, field, message) {
        const errEl = document.getElementById(`err-${prefix}-${field}`);
        if (!errEl) return;
        errEl.textContent = message;
        errEl.classList.add('visible');
        const prev = errEl.previousElementSibling;
        const inputEl = prev && prev.classList.contains('pwd-input-wrap')
            ? prev.querySelector('.form-control')
            : prev;
        if (inputEl && inputEl.classList.contains('form-control')) {
            inputEl.classList.add('is-invalid');
        }
    }

    function focusFirstInvalid(formEl) {
        const firstInvalid = formEl ? formEl.querySelector('.form-control.is-invalid') : null;
        if (firstInvalid && typeof firstInvalid.focus === 'function') {
            firstInvalid.focus();
        }
    }

    /**
     * Lấy 2 chữ cái đầu của Họ và Tên (VD: "Nguyễn Minh Hưng" -> "NH")
     */
    function getTwoInitials(fullName) {
        const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
        if (parts.length === 0) return 'CG';
        if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
        const first = parts[0].charAt(0);
        const last = parts[parts.length - 1].charAt(0);
        return (first + last).toUpperCase();
    }

    function renderProfileData(profile) {
        const isAdmin = profile.role === 'admin';
        const roleText = isAdmin ? '★ Quản trị viên' : 'Thành viên';

        document.getElementById('profileAvatarInitial').textContent = getTwoInitials(profile.full_name);
        document.getElementById('profileDisplayName').textContent = profile.full_name;
        const roleBadge = document.getElementById('profileRoleBadge');
        roleBadge.textContent = roleText;
        roleBadge.className = isAdmin ? 'role-badge admin' : 'role-badge';

        document.getElementById('profileDisplayCreatedAt').textContent =
            CineGoAPI.formatDateTimeVi(profile.created_at) || '-';

        const totalOrders = Math.max(0, Number(profile.total_bookings || 0));
        const paidOrders = Math.max(0, Number(profile.paid_bookings || 0));
        const cancelledOrders = Math.max(0, totalOrders - paidOrders);
        document.getElementById('profileDisplayBookings').textContent =
            `${totalOrders} đơn • ${paidOrders} còn hiệu lực • ${cancelledOrders} đã hủy`;

        const btnGoAdmin = document.getElementById('btnProfileGoAdmin');
        if (btnGoAdmin) {
            const adminHref = window.location.pathname.includes('/public/') ? '../admin/index.html' : 'admin/index.html';
            btnGoAdmin.href = adminHref;
            btnGoAdmin.classList.toggle('is-hidden', !isAdmin);
        }

        document.getElementById('profileFullName').value = profile.full_name || '';
        document.getElementById('profilePhone').value = profile.phone || '';
        document.getElementById('profileEmailReadonly').value = profile.email || '';
        document.getElementById('profileRoleReadonly').value = isAdmin ? 'Quản trị viên (Admin)' : 'Thành viên (Member)';
    }

    async function loadProfile() {
        stateBox.innerHTML = CineGoAPI.renderLoadingState('Đang tải thông tin hồ sơ cá nhân...');
        stateBox.classList.remove('is-hidden');
        contentGrid.classList.add('is-hidden');

        const res = await CineGoAPI.request('profile.php?action=get', { method: 'GET' });

        if (res.status === 401 || res.status === 403 || (res.data && res.data.require_login)) {
            window.location.href = 'login.html?return_url=' + encodeURIComponent('profile.html');
            return;
        }

        if (!res.success || !res.data.profile) {
            stateBox.innerHTML = CineGoAPI.renderErrorState(
                res.message || 'Không thể tải hồ sơ cá nhân lúc này.',
                'Thử tải lại trang'
            );
            return;
        }

        renderProfileData(res.data.profile);
        stateBox.classList.add('is-hidden');
        contentGrid.classList.remove('is-hidden');
    }

    updateForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        clearFormErrors(updateForm);
        setBanner(infoAlert, '');

        const btnSave = document.getElementById('btnSaveProfile');
        if (btnSave.disabled) return;

        const fullName = document.getElementById('profileFullName').value.trim();
        const phone = document.getElementById('profilePhone').value.trim().replace(/[\s.\-]+/g, '');

        let hasErr = false;
        if (fullName.length < 2 || fullName.length > 100) {
            setFieldError('profile', 'full_name', 'Họ và tên phải có độ dài từ 2 đến 100 ký tự.');
            hasErr = true;
        }
        if (!/^0[0-9]{9}$/.test(phone)) {
            setFieldError('profile', 'phone', 'Số điện thoại phải gồm đúng 10 chữ số (bắt đầu bằng số 0).');
            hasErr = true;
        }
        if (hasErr) {
            setBanner(infoAlert, 'Vui lòng kiểm tra lại trường được đánh dấu đỏ bên trên.', 'error');
            focusFirstInvalid(updateForm);
            return;
        }

        btnSave.disabled = true;
        btnSave.classList.add('is-loading');
        btnSave.textContent = 'Đang lưu...';

        const res = await CineGoAPI.request('profile.php?action=update', {
            method: 'POST',
            body: { full_name: fullName, phone }
        });

        btnSave.disabled = false;
        btnSave.classList.remove('is-loading');
        btnSave.textContent = 'Lưu thông tin cá nhân';

        if (res.status === 401 || res.status === 403 || (res.data && res.data.require_login)) {
            window.location.href = 'login.html?return_url=' + encodeURIComponent('profile.html');
            return;
        }

        if (!res.success) {
            setBanner(infoAlert, res.message || 'Không thể cập nhật thông tin.', 'error');
            if (res.data && res.data.errors) {
                Object.entries(res.data.errors).forEach(([k, msg]) => setFieldError('profile', k, msg));
            }
            focusFirstInvalid(updateForm);
            return;
        }

        if (res.data && res.data.profile) {
            renderProfileData(res.data.profile);
        }
        await CineGoAPI.syncSession();
        setBanner(infoAlert, res.message || 'Đã lưu thay đổi thông tin hồ sơ cá nhân.', 'success');
    });

    passwordForm.addEventListener('submit', async (ev) => {
        ev.preventDefault();
        clearFormErrors(passwordForm);
        setBanner(pwdAlert, '');

        const btnPwd = document.getElementById('btnChangePassword');
        if (btnPwd.disabled) return;

        const currentPassword = document.getElementById('currentPassword').value;
        const newPassword = document.getElementById('newPassword').value;
        const confirmPassword = document.getElementById('confirmNewPassword').value;

        let hasErr = false;
        if (!currentPassword) {
            setFieldError('pwd', 'current_password', 'Vui lòng nhập mật khẩu hiện tại.');
            hasErr = true;
        }
        if (newPassword.length < 6 || newPassword.length > 72) {
            setFieldError('pwd', 'new_password', 'Mật khẩu mới phải có độ dài từ 6 đến 72 ký tự.');
            hasErr = true;
        } else if (currentPassword && newPassword === currentPassword) {
            setFieldError('pwd', 'new_password', 'Mật khẩu mới phải khác mật khẩu hiện tại.');
            hasErr = true;
        }
        if (!confirmPassword || newPassword !== confirmPassword) {
            setFieldError('pwd', 'confirm_password', 'Mật khẩu mới nhập lại không khớp.');
            hasErr = true;
        }
        if (hasErr) {
            setBanner(pwdAlert, 'Vui lòng kiểm tra lại các ô mật khẩu được đánh dấu đỏ bên trên.', 'error');
            focusFirstInvalid(passwordForm);
            return;
        }

        btnPwd.disabled = true;
        btnPwd.classList.add('is-loading');
        btnPwd.textContent = 'Đang lưu...';

        const res = await CineGoAPI.request('profile.php?action=change_password', {
            method: 'POST',
            body: {
                current_password: currentPassword,
                new_password: newPassword,
                confirm_password: confirmPassword
            }
        });

        btnPwd.disabled = false;
        btnPwd.classList.remove('is-loading');
        btnPwd.textContent = 'Cập nhật mật khẩu mới';

        if (res.status === 401 || (res.status === 403 && res.data && res.data.require_login)) {
            window.location.href = 'login.html?return_url=' + encodeURIComponent('profile.html');
            return;
        }

        if (!res.success) {
            setBanner(pwdAlert, res.message || 'Đổi mật khẩu chưa thành công.', 'error');
            if (res.data && res.data.errors) {
                Object.entries(res.data.errors).forEach(([k, msg]) => setFieldError('pwd', k, msg));
            }
            focusFirstInvalid(passwordForm);
            return;
        }

        if (res.data && res.data.csrf_token) {
            CineGoAPI.setCsrfToken(res.data.csrf_token);
        }
        passwordForm.reset();
        passwordForm.querySelectorAll('.form-control').forEach((inp) => { inp.type = 'password'; });
        passwordForm.querySelectorAll('.pwd-toggle-btn').forEach((btn) => {
            btn.innerHTML = EYE_OPEN_SVG;
            btn.setAttribute('aria-label', 'Hiện mật khẩu');
            btn.setAttribute('title', 'Hiện mật khẩu');
        });
        setBanner(pwdAlert, res.message || 'Đổi mật khẩu thành công.', 'success');
    });

    await loadProfile();
});
