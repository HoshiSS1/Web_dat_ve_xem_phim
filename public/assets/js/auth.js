/**
 * ============================================================================
 * TÊN FILE: public/assets/js/auth.js
 * MỤC ĐÍCH: Xử lý toàn bộ sự kiện trên trang public/login.html:
 *           - Chuyển đổi qua lại giữa 2 tab Đăng nhập và Đăng ký.
 *           - Kiểm tra dữ liệu đầu vào ở phía Client trước khi gửi request.
 *           - Gửi Fetch API tới api/auth.php kèm CSRF Token và bảo vệ return_url.
 * ============================================================================
 */

document.addEventListener('DOMContentLoaded', async () => {
    const tabBtnLogin = document.getElementById('tabBtnLogin');
    const tabBtnRegister = document.getElementById('tabBtnRegister');
    const loginForm = document.getElementById('loginForm');
    const registerForm = document.getElementById('registerForm');
    const authAlertBox = document.getElementById('authAlertBox');

    await CineGoAPI.syncSession();

    const urlParams = new URLSearchParams(window.location.search);
    if (urlParams.get('tab') === 'register') {
        switchTab('register');
    }
    if (urlParams.get('logged_out') === '1') {
        showAlert('Bạn đã đăng xuất thành công khỏi hệ thống CineGo.', 'success');
    }

    tabBtnLogin.addEventListener('click', () => switchTab('login'));
    tabBtnRegister.addEventListener('click', () => switchTab('register'));

    document.getElementById('btnFillMember').addEventListener('click', () => {
        switchTab('login');
        document.getElementById('loginEmail').value = 'minhhung@cinego.vn';
        document.getElementById('loginPassword').value = '123456';
        clearFieldErrors();
        showAlert('Đã điền tài khoản Thành viên mẫu. Nhấn "Đăng nhập vào CineGo" để tiếp tục.', 'success');
    });

    document.getElementById('btnFillAdmin').addEventListener('click', () => {
        switchTab('login');
        document.getElementById('loginEmail').value = 'admin@cinego.vn';
        document.getElementById('loginPassword').value = '123456';
        clearFieldErrors();
        showAlert('Đã điền tài khoản Quản trị viên. Nhấn "Đăng nhập vào CineGo" để tiếp tục.', 'success');
    });

    loginForm.addEventListener('submit', handleLoginSubmit);
    registerForm.addEventListener('submit', handleRegisterSubmit);

    function switchTab(tabName) {
        clearFieldErrors();
        hideAlert();

        if (tabName === 'register') {
            tabBtnLogin.classList.remove('active');
            tabBtnLogin.setAttribute('aria-selected', 'false');
            tabBtnRegister.classList.add('active');
            tabBtnRegister.setAttribute('aria-selected', 'true');
            loginForm.classList.add('is-hidden');
            registerForm.classList.remove('is-hidden');
        } else {
            tabBtnRegister.classList.remove('active');
            tabBtnRegister.setAttribute('aria-selected', 'false');
            tabBtnLogin.classList.add('active');
            tabBtnLogin.setAttribute('aria-selected', 'true');
            registerForm.classList.add('is-hidden');
            loginForm.classList.remove('is-hidden');
        }
    }

    function showAlert(message, type = 'error') {
        authAlertBox.textContent = message;
        authAlertBox.className = `alert-box show ${type === 'success' ? 'alert-success' : 'alert-error'}`;
    }

    function hideAlert() {
        authAlertBox.textContent = '';
        authAlertBox.className = 'alert-box';
    }

    function clearFieldErrors() {
        document.querySelectorAll('.field-error').forEach((el) => {
            el.textContent = '';
            el.classList.remove('visible');
        });
        document.querySelectorAll('.form-control').forEach((input) => {
            input.classList.remove('is-invalid');
        });
    }

    function setFieldError(prefix, fieldName, errorMessage) {
        const errorEl = document.getElementById(`err-${prefix}-${fieldName}`);
        if (errorEl) {
            errorEl.textContent = errorMessage;
            errorEl.classList.add('visible');
            const inputEl = errorEl.previousElementSibling;
            if (inputEl && inputEl.classList.contains('form-control')) {
                inputEl.classList.add('is-invalid');
            }
        }
    }

    function isValidEmail(email) {
        return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    }

    function isValidVietnamPhone(phone) {
        const cleaned = String(phone || '').replace(/[\s.\-]+/g, '');
        return /^0[0-9]{9}$/.test(cleaned);
    }

    function isSafeRelativeReturnUrl(url) {
        if (!url || typeof url !== 'string') return false;
        const trimmed = url.trim();
        if (
            trimmed === '' ||
            trimmed.startsWith('//') ||
            trimmed.startsWith('/') ||
            /[\x00-\x1f\\]/.test(trimmed) ||
            /^[a-zA-Z][a-zA-Z0-9+.-]*:/i.test(trimmed)
        ) {
            return false;
        }
        return true;
    }

    function resolvePostAuthRedirectUrl(user, apiRedirectUrl) {
        const returnUrl = urlParams.get('return_url');
        const isAdmin = user && user.role === 'admin';

        if (isSafeRelativeReturnUrl(returnUrl)) {
            const isReturningToAdmin = returnUrl.includes('admin');
            if (isReturningToAdmin && !isAdmin) {
                return 'index.html';
            }
            return returnUrl.trim();
        }

        if (isAdmin) {
            return apiRedirectUrl || '../admin/index.html';
        }
        return 'index.html';
    }

    async function handleLoginSubmit(event) {
        event.preventDefault();
        clearFieldErrors();
        hideAlert();

        const email = document.getElementById('loginEmail').value.trim();
        const password = document.getElementById('loginPassword').value;

        let hasClientError = false;
        if (!email || !isValidEmail(email)) {
            setFieldError('login', 'email', 'Vui lòng nhập địa chỉ email đúng định dạng.');
            hasClientError = true;
        }
        if (!password) {
            setFieldError('login', 'password', 'Vui lòng nhập mật khẩu.');
            hasClientError = true;
        }
        if (hasClientError) {
            return;
        }

        const submitBtn = document.getElementById('btnSubmitLogin');
        submitBtn.disabled = true;
        submitBtn.classList.add('is-loading');
        submitBtn.textContent = 'Đang xác thực...';

        const res = await CineGoAPI.request('auth.php?action=login', {
            method: 'POST',
            body: { email, password }
        });

        submitBtn.disabled = false;
        submitBtn.classList.remove('is-loading');
        submitBtn.textContent = 'Đăng nhập vào CineGo';

        if (!res.success) {
            showAlert(res.message || 'Đăng nhập thất bại.', 'error');
            if (res.data && res.data.errors) {
                Object.entries(res.data.errors).forEach(([field, msg]) => {
                    setFieldError('login', field, msg);
                });
            }
            return;
        }

        showAlert(res.message, 'success');
        await CineGoAPI.syncSession();

        const targetUrl = resolvePostAuthRedirectUrl(res.data.user, res.data.redirect_url);
        setTimeout(() => {
            window.location.href = targetUrl;
        }, 500);
    }

    async function handleRegisterSubmit(event) {
        event.preventDefault();
        clearFieldErrors();
        hideAlert();

        const full_name = document.getElementById('regFullName').value.trim();
        const email = document.getElementById('regEmail').value.trim();
        const phone = document.getElementById('regPhone').value.trim().replace(/[\s.\-]+/g, '');
        const password = document.getElementById('regPassword').value;
        const password_confirm = document.getElementById('regPasswordConfirm').value;

        let hasClientError = false;

        if (full_name.length < 2 || full_name.length > 100) {
            setFieldError('reg', 'full_name', 'Họ và tên phải từ 2 đến 100 ký tự.');
            hasClientError = true;
        }
        if (!isValidEmail(email)) {
            setFieldError('reg', 'email', 'Địa chỉ email không đúng định dạng.');
            hasClientError = true;
        }
        if (!isValidVietnamPhone(phone)) {
            setFieldError('reg', 'phone', 'Số điện thoại phải gồm đúng 10 chữ số (bắt đầu bằng số 0).');
            hasClientError = true;
        }
        if (password.length < 6) {
            setFieldError('reg', 'password', 'Mật khẩu phải có ít nhất 6 ký tự.');
            hasClientError = true;
        }
        if (password !== password_confirm || !password_confirm) {
            setFieldError('reg', 'password_confirm', 'Mật khẩu xác nhận không khớp.');
            hasClientError = true;
        }

        if (hasClientError) {
            return;
        }

        const submitBtn = document.getElementById('btnSubmitRegister');
        submitBtn.disabled = true;
        submitBtn.classList.add('is-loading');
        submitBtn.textContent = 'Đang tạo tài khoản...';

        const res = await CineGoAPI.request('auth.php?action=register', {
            method: 'POST',
            body: {
                full_name,
                email,
                phone,
                password,
                password_confirm
            }
        });

        submitBtn.disabled = false;
        submitBtn.classList.remove('is-loading');
        submitBtn.textContent = 'Tạo tài khoản Thành viên';

        if (!res.success) {
            showAlert(res.message || 'Đăng ký thất bại.', 'error');
            if (res.data && res.data.errors) {
                Object.entries(res.data.errors).forEach(([field, msg]) => {
                    setFieldError('reg', field, msg);
                });
            }
            return;
        }

        showAlert(res.message, 'success');
        await CineGoAPI.syncSession();

        const targetUrl = resolvePostAuthRedirectUrl(res.data.user, res.data.redirect_url);
        setTimeout(() => {
            window.location.href = targetUrl;
        }, 600);
    }
});
