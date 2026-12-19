<?php
// includes/mail_service.php
// =========================================================================
// DỊCH VỤ GỬI EMAIL XÁC NHẬN ĐẶT VÉ & HỦY VÉ (SMTP THUẦN PHP 8 — KHÔNG THƯ VIỆN NGOÀI)
// =========================================================================

declare(strict_types=1);

require_once __DIR__ . '/helpers.php';

/**
 * Gửi email xác nhận ngay sau khi đặt vé thành công (best-effort, không ném lỗi làm hỏng đơn).
 */
function sendBookingConfirmationEmail(PDO $pdo, int $bookingId): array
{
    try {
        $payload = fetchBookingEmailPayload($pdo, $bookingId);
        if (!$payload) {
            return [
                'sent'      => false,
                'mode'      => 'skipped',
                'recipient' => '',
                'message'   => 'Không tìm thấy dữ liệu đơn vé để gửi email.',
            ];
        }

        $subject = sprintf(
            '[CineGo Đà Nẵng] Xác nhận vé %s — %s',
            $payload['booking_code'],
            $payload['movie_title']
        );

        $htmlBody = renderBookingConfirmationEmailHtml($payload);
        $textBody = renderBookingConfirmationEmailText($payload);

        return dispatchCineGoEmail(
            $payload['customer_email'],
            $payload['customer_name'],
            $subject,
            $htmlBody,
            $textBody,
            'confirm_' . $payload['booking_code']
        );
    } catch (Throwable $ex) {
        error_log('[CineGo Mail Confirm] ' . $ex->getMessage());
        return [
            'sent'      => false,
            'mode'      => 'failed',
            'recipient' => '',
            'message'   => 'Không thể gửi email xác nhận lúc này.',
        ];
    }
}

/**
 * Gửi email thông báo ngay sau khi khách hủy vé thành công (best-effort, không ném lỗi làm hỏng thao tác).
 */
function sendBookingCancellationEmail(PDO $pdo, int $bookingId): array
{
    try {
        $payload = fetchBookingEmailPayload($pdo, $bookingId);
        if (!$payload) {
            return [
                'sent'      => false,
                'mode'      => 'skipped',
                'recipient' => '',
                'message'   => 'Không tìm thấy dữ liệu đơn vé để gửi email hủy.',
            ];
        }

        $subject = sprintf(
            '[CineGo Đà Nẵng] Xác nhận hủy vé %s — %s',
            $payload['booking_code'],
            $payload['movie_title']
        );

        $htmlBody = renderBookingCancellationEmailHtml($payload);
        $textBody = renderBookingCancellationEmailText($payload);

        return dispatchCineGoEmail(
            $payload['customer_email'],
            $payload['customer_name'],
            $subject,
            $htmlBody,
            $textBody,
            'cancel_' . $payload['booking_code']
        );
    } catch (Throwable $ex) {
        error_log('[CineGo Mail Cancel] ' . $ex->getMessage());
        return [
            'sent'      => false,
            'mode'      => 'failed',
            'recipient' => '',
            'message'   => 'Không thể gửi email thông báo hủy vé lúc này.',
        ];
    }
}

/**
 * Truy vấn đầy đủ thông tin vé, phim, suất chiếu, phòng chiếu và khách hàng phục vụ dựng nội dung email.
 */
function fetchBookingEmailPayload(PDO $pdo, int $bookingId): ?array
{
    $stmt = $pdo->prepare("
        SELECT
            b.id AS booking_id,
            b.booking_code,
            b.seat_snapshot,
            b.total_amount,
            b.payment_method,
            b.status,
            b.booked_at,
            b.cancelled_at,
            u.full_name AS customer_name,
            u.email AS customer_email,
            st.start_time,
            st.end_time,
            m.title AS movie_title,
            m.genre AS movie_genre,
            m.duration_minutes,
            m.age_rating,
            r.name AS room_name,
            r.screen_type
        FROM bookings b
        INNER JOIN users u ON u.id = b.user_id
        INNER JOIN showtimes st ON st.id = b.showtime_id
        INNER JOIN movies m ON m.id = st.movie_id
        INNER JOIN rooms r ON r.id = st.room_id
        WHERE b.id = :booking_id
        LIMIT 1
    ");
    $stmt->execute([':booking_id' => $bookingId]);
    $row = $stmt->fetch();

    if (!$row) {
        return null;
    }

    $startTs = strtotime((string)$row['start_time']);
    $endTs   = strtotime((string)$row['end_time']);
    $bookedTs = !empty($row['booked_at']) ? strtotime((string)$row['booked_at']) : time();
    $cancelledTs = !empty($row['cancelled_at']) ? strtotime((string)$row['cancelled_at']) : time();

    return [
        'booking_id'          => (int)$row['booking_id'],
        'booking_code'        => (string)$row['booking_code'],
        'seat_snapshot'       => (string)$row['seat_snapshot'],
        'total_amount'        => (float)$row['total_amount'],
        'total_formatted'     => formatVndMail((float)$row['total_amount']),
        'payment_method'      => (string)$row['payment_method'],
        'payment_label'       => getPaymentMethodLabelMail((string)$row['payment_method']),
        'status'              => (string)$row['status'],
        'booked_at_vi'        => $bookedTs ? date('d/m/Y H:i', $bookedTs) : '',
        'cancelled_at_vi'     => $cancelledTs ? date('d/m/Y H:i', $cancelledTs) : '',
        'customer_name'       => (string)$row['customer_name'],
        'customer_email'      => trim((string)$row['customer_email']),
        'show_date'           => $startTs ? date('d/m/Y', $startTs) : '',
        'start_clock'         => $startTs ? date('H:i', $startTs) : '',
        'end_clock'           => $endTs ? date('H:i', $endTs) : '',
        'time_slot_label'     => getTimeSlotLabel(getTimeSlotFromDateTime((string)$row['start_time'])),
        'movie_title'         => (string)$row['movie_title'],
        'movie_genre'         => (string)$row['movie_genre'],
        'duration_minutes'    => (int)$row['duration_minutes'],
        'age_rating'          => (string)$row['age_rating'],
        'room_name'           => (string)$row['room_name'],
        'screen_type'         => (string)$row['screen_type'],
    ];
}

/**
 * Điều phối gửi email: gửi SMTP thật khi cấu hình đầy đủ, bỏ qua domain mẫu khi bật guard,
 * và lưu bản xem trước HTML nếu bật MAIL_SAVE_PREVIEW_FALLBACK.
 */
function dispatchCineGoEmail(
    string $toEmail,
    string $toName,
    string $subject,
    string $htmlBody,
    string $textBody,
    string $previewTag = 'mail'
): array {
    $toEmail = trim($toEmail);
    if ($toEmail === '' || filter_var($toEmail, FILTER_VALIDATE_EMAIL) === false) {
        return [
            'sent'      => false,
            'mode'      => 'skipped',
            'recipient' => $toEmail,
            'message'   => 'Địa chỉ email người nhận không hợp lệ.',
        ];
    }

    $isDemoDomain = isDemoEmailDomain($toEmail);
    $smtpEnabled  = (bool)MAIL_ENABLED;
    $smtpUser     = trim((string)MAIL_SMTP_USERNAME);
    $smtpPass     = preg_replace('/\s+/', '', (string)MAIL_SMTP_PASSWORD) ?? '';
    $fromEmail    = trim((string)MAIL_FROM_ADDRESS) !== '' ? trim((string)MAIL_FROM_ADDRESS) : $smtpUser;
    $fromName     = trim((string)MAIL_FROM_NAME) !== '' ? trim((string)MAIL_FROM_NAME) : 'CineGo Đà Nẵng';

    // 1. Chưa bật SMTP hoặc thiếu thông tin đăng nhập -> lưu bản xem trước cục bộ (nếu bật)
    if (!$smtpEnabled || $smtpUser === '' || $smtpPass === '' || $fromEmail === '') {
        $previewPath = saveEmailPreviewHtml($previewTag, $toEmail, $subject, $htmlBody);
        return [
            'sent'         => false,
            'mode'         => $previewPath ? 'preview' : 'skipped',
            'recipient'    => $toEmail,
            'preview_file' => $previewPath,
            'message'      => 'Chưa cấu hình SMTP thật (đã lưu bản xem trước HTML cục bộ).',
        ];
    }

    // 2. Email thuộc tên miền demo mẫu (@cinego.vn, @example.com...) -> không gửi SMTP thật để tránh bounce Gmail
    if ((bool)MAIL_SKIP_DEMO_DOMAINS && $isDemoDomain) {
        $previewPath = saveEmailPreviewHtml($previewTag, $toEmail, $subject, $htmlBody);
        return [
            'sent'         => false,
            'mode'         => $previewPath ? 'preview' : 'skipped',
            'recipient'    => $toEmail,
            'preview_file' => $previewPath,
            'message'      => 'Tài khoản dùng email mẫu nội bộ nên bỏ qua gửi SMTP thật.',
        ];
    }

    // 3. Gửi email thật qua SMTP
    try {
        sendEmailViaSmtp([
            'host'       => (string)MAIL_SMTP_HOST,
            'port'       => (int)MAIL_SMTP_PORT,
            'encryption' => strtolower(trim((string)MAIL_SMTP_ENCRYPTION)),
            'username'   => $smtpUser,
            'password'   => $smtpPass,
            'from_email' => $fromEmail,
            'from_name'  => $fromName,
            'to_email'   => $toEmail,
            'to_name'    => $toName,
            'subject'    => $subject,
            'html_body'  => $htmlBody,
            'text_body'  => $textBody,
            'timeout'    => max(3, (int)MAIL_SMTP_TIMEOUT),
        ]);

        return [
            'sent'      => true,
            'mode'      => 'smtp',
            'recipient' => $toEmail,
            'message'   => "Đã gửi email tới {$toEmail}.",
        ];
    } catch (Throwable $smtpEx) {
        error_log('[CineGo SMTP Error] ' . $smtpEx->getMessage());
        $previewPath = saveEmailPreviewHtml($previewTag, $toEmail, $subject, $htmlBody);
        return [
            'sent'         => false,
            'mode'         => 'failed',
            'recipient'    => $toEmail,
            'preview_file' => $previewPath,
            'message'      => 'Gửi email qua SMTP không thành công: ' . $smtpEx->getMessage(),
        ];
    }
}

/**
 * Kiểm tra email có thuộc tên miền mẫu nội bộ không.
 */
function isDemoEmailDomain(string $email): bool
{
    $atPos = strrpos($email, '@');
    if ($atPos === false) {
        return true;
    }
    $domain = strtolower(substr($email, $atPos + 1));
    $demoDomains = ['cinego.vn', 'example.com', 'example.org', 'example.net', 'test.local', 'localhost'];
    return in_array($domain, $demoDomains, true);
}

/**
 * Lưu bản xem trước email HTML trong storage/mail_previews/ (nếu bật MAIL_SAVE_PREVIEW_FALLBACK).
 */
function saveEmailPreviewHtml(string $tag, string $toEmail, string $subject, string $htmlBody): ?string
{
    if (!defined('MAIL_SAVE_PREVIEW_FALLBACK') || !MAIL_SAVE_PREVIEW_FALLBACK) {
        return null;
    }

    $dir = dirname(__DIR__) . DIRECTORY_SEPARATOR . 'storage' . DIRECTORY_SEPARATOR . 'mail_previews';
    if (!is_dir($dir) && !@mkdir($dir, 0775, true) && !is_dir($dir)) {
        return null;
    }

    $safeTag = preg_replace('/[^A-Za-z0-9_-]/', '_', $tag) ?: 'mail';
    $filename = date('Ymd_His') . '_' . $safeTag . '.html';
    $fullPath = $dir . DIRECTORY_SEPARATOR . $filename;

    $banner = sprintf(
        "<!-- CineGo Mail Preview | To: %s | Subject: %s | Saved: %s -->\n",
        str_replace('-->', '', $toEmail),
        str_replace('-->', '', $subject),
        date('Y-m-d H:i:s')
    );

    if (@file_put_contents($fullPath, $banner . $htmlBody) === false) {
        return null;
    }

    return 'storage/mail_previews/' . $filename;
}

/**
 * Client SMTP thuần PHP 8 hỗ trợ STARTTLS (587), SSL (465) và AUTH LOGIN.
 */
function sendEmailViaSmtp(array $cfg): void
{
    $host       = trim((string)$cfg['host']);
    $port       = (int)$cfg['port'];
    $encryption = (string)$cfg['encryption'];
    $timeout    = (int)$cfg['timeout'];

    if ($host === '' || $port <= 0) {
        throw new RuntimeException('Cấu hình máy chủ SMTP chưa đầy đủ.');
    }

    $remote = ($encryption === 'ssl' ? 'ssl://' : 'tcp://') . $host . ':' . $port;
    $context = stream_context_create([
        'ssl' => [
            'verify_peer'       => true,
            'verify_peer_name'  => true,
            'allow_self_signed' => false,
        ],
    ]);

    $errno = 0;
    $errstr = '';
    $socket = @stream_socket_client(
        $remote,
        $errno,
        $errstr,
        $timeout,
        STREAM_CLIENT_CONNECT,
        $context
    );

    if (!is_resource($socket)) {
        throw new RuntimeException("Không thể kết nối SMTP ({$host}:{$port}): [{$errno}] {$errstr}");
    }

    stream_set_timeout($socket, $timeout);

    try {
        smtpExpect($socket, [220]);

        $ehloHost = preg_replace('/[^A-Za-z0-9.-]/', '', (string)($_SERVER['SERVER_NAME'] ?? 'localhost')) ?: 'localhost';
        smtpCommand($socket, "EHLO {$ehloHost}", [250]);

        if ($encryption === 'tls') {
            smtpCommand($socket, 'STARTTLS', [220]);
            $cryptoMethod = STREAM_CRYPTO_METHOD_TLSv1_2_CLIENT;
            if (defined('STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT')) {
                $cryptoMethod |= STREAM_CRYPTO_METHOD_TLSv1_3_CLIENT;
            }
            if (!@stream_socket_enable_crypto($socket, true, $cryptoMethod)) {
                throw new RuntimeException('Không thể nâng cấp kết nối STARTTLS với máy chủ SMTP.');
            }
            smtpCommand($socket, "EHLO {$ehloHost}", [250]);
        }

        if ($cfg['username'] !== '') {
            smtpCommand($socket, 'AUTH LOGIN', [334]);
            smtpCommand($socket, base64_encode((string)$cfg['username']), [334]);
            smtpCommand($socket, base64_encode((string)$cfg['password']), [235]);
        }

        $fromEmail = sanitizeEmailAddress((string)$cfg['from_email']);
        $toEmail   = sanitizeEmailAddress((string)$cfg['to_email']);

        smtpCommand($socket, "MAIL FROM:<{$fromEmail}>", [250]);
        smtpCommand($socket, "RCPT TO:<{$toEmail}>", [250, 251]);
        smtpCommand($socket, 'DATA', [354]);

        $rawMessage = buildMimeMessage(
            $fromEmail,
            (string)$cfg['from_name'],
            $toEmail,
            (string)$cfg['to_name'],
            (string)$cfg['subject'],
            (string)$cfg['html_body'],
            (string)$cfg['text_body']
        );

        // RFC 5321 dot-stuffing và kết thúc DATA bằng CRLF.CRLF
        $stuffed = preg_replace('/^\./m', '..', $rawMessage);
        $written = @fwrite($socket, $stuffed . "\r\n.\r\n");
        if ($written === false) {
            throw new RuntimeException('Lỗi khi ghi nội dung email lên kết nối SMTP.');
        }

        smtpExpect($socket, [250]);
        @fwrite($socket, "QUIT\r\n");
    } finally {
        fclose($socket);
    }
}

function smtpCommand($socket, string $command, array $expectedCodes): string
{
    $written = @fwrite($socket, $command . "\r\n");
    if ($written === false) {
        throw new RuntimeException('Không thể gửi lệnh tới máy chủ SMTP.');
    }
    return smtpExpect($socket, $expectedCodes);
}

function smtpExpect($socket, array $expectedCodes): string
{
    $response = '';
    while (($line = fgets($socket, 515)) !== false) {
        $response .= $line;
        // Dòng cuối của phản hồi SMTP có dấu cách ở vị trí thứ 4 (VD: "250 OK")
        if (strlen($line) < 4 || $line[3] === ' ') {
            break;
        }
    }

    $meta = stream_get_meta_data($socket);
    if (!empty($meta['timed_out'])) {
        throw new RuntimeException('Hết thời gian chờ phản hồi từ máy chủ SMTP.');
    }

    $code = (int)substr(trim($response), 0, 3);
    if (!in_array($code, $expectedCodes, true)) {
        $cleanResp = trim(preg_replace('/\s+/', ' ', $response) ?? $response);
        throw new RuntimeException("Máy chủ SMTP trả mã {$code}: {$cleanResp}");
    }

    return $response;
}

function sanitizeEmailAddress(string $email): string
{
    $clean = trim(str_replace(["\r", "\n", '<', '>'], '', $email));
    if (filter_var($clean, FILTER_VALIDATE_EMAIL) === false) {
        throw new RuntimeException('Địa chỉ email không hợp lệ.');
    }
    return $clean;
}

function encodeMimeHeader(string $value): string
{
    $clean = trim(str_replace(["\r", "\n"], ' ', $value));
    if ($clean === '') {
        return '';
    }
    if (!preg_match('/[^\x20-\x7E]/', $clean)) {
        return $clean;
    }
    return '=?UTF-8?B?' . base64_encode($clean) . '?=';
}

function buildMimeMessage(
    string $fromEmail,
    string $fromName,
    string $toEmail,
    string $toName,
    string $subject,
    string $htmlBody,
    string $textBody
): string {
    $boundary = '=_CineGo_' . bin2hex(random_bytes(12));
    $domain   = substr(strrchr($fromEmail, '@') ?: '@cinego.local', 1);
    $msgId    = sprintf('<%s.%s@%s>', date('YmdHis'), bin2hex(random_bytes(6)), $domain);

    $encodedFrom = $fromName !== ''
        ? encodeMimeHeader($fromName) . " <{$fromEmail}>"
        : "<{$fromEmail}>";
    $encodedTo = $toName !== ''
        ? encodeMimeHeader($toName) . " <{$toEmail}>"
        : "<{$toEmail}>";

    $headers = [
        'Date: ' . date('r'),
        'Message-ID: ' . $msgId,
        'From: ' . $encodedFrom,
        'To: ' . $encodedTo,
        'Subject: ' . encodeMimeHeader($subject),
        'MIME-Version: 1.0',
        'Content-Type: multipart/alternative; boundary="' . $boundary . '"',
    ];

    $parts = [];

    // Plain-text fallback
    $parts[] = '--' . $boundary . "\r\n"
        . "Content-Type: text/plain; charset=UTF-8\r\n"
        . "Content-Transfer-Encoding: base64\r\n\r\n"
        . rtrim(chunk_split(base64_encode($textBody), 76, "\r\n"));

    // HTML rich version
    $parts[] = '--' . $boundary . "\r\n"
        . "Content-Type: text/html; charset=UTF-8\r\n"
        . "Content-Transfer-Encoding: base64\r\n\r\n"
        . rtrim(chunk_split(base64_encode($htmlBody), 76, "\r\n"));

    return implode("\r\n", $headers)
        . "\r\n\r\n"
        . implode("\r\n", $parts)
        . "\r\n--" . $boundary . "--";
}

function formatVndMail(float $amount): string
{
    return number_format($amount, 0, ',', '.') . ' đ';
}

function getPaymentMethodLabelMail(string $method): string
{
    return match (strtoupper(trim($method))) {
        'SIMULATED_QR'   => 'VietQR (Thử nghiệm)',
        'SIMULATED_MOMO' => 'Ví MoMo (Thử nghiệm)',
        'SIMULATED_ATM'  => 'Thẻ ATM nội địa (Thử nghiệm)',
        default          => $method !== '' ? $method : 'Thanh toán thử nghiệm',
    };
}

/**
 * Mẫu email HTML xác nhận đặt vé thành công (đồng bộ bảng màu CineGo Đà Nẵng).
 */
function renderBookingConfirmationEmailHtml(array $t): string
{
    $name        = escapeHtml($t['customer_name']);
    $code        = escapeHtml($t['booking_code']);
    $movie       = escapeHtml($t['movie_title']);
    $age         = escapeHtml($t['age_rating']);
    $genre       = escapeHtml($t['movie_genre']);
    $duration    = (int)$t['duration_minutes'];
    $showDate    = escapeHtml($t['show_date']);
    $showClock   = escapeHtml($t['start_clock'] . ' – ' . $t['end_clock']);
    $room        = escapeHtml($t['room_name'] . ' (' . $t['screen_type'] . ')');
    $seats       = escapeHtml($t['seat_snapshot']);
    $payment     = escapeHtml($t['payment_label']);
    $total       = escapeHtml($t['total_formatted']);
    $bookedAt    = escapeHtml($t['booked_at_vi']);
    $cancelHours = (int)round(MIN_MINUTES_BEFORE_SHOWTIME_TO_CANCEL / 60);

    return <<<HTML
<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Xác nhận vé điện tử {$code}</title>
</head>
<body style="margin:0;padding:0;background-color:#f5f2eb;font-family:'Segoe UI',Arial,Helvetica,sans-serif;color:#1c1917;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f5f2eb;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#fffdf8;border:1px solid #e2d9ca;border-radius:14px;overflow:hidden;">
          <!-- Header -->
          <tr>
            <td style="background-color:#1c1917;padding:24px 28px;border-bottom:4px solid #bd2b20;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="font-size:19px;font-weight:800;color:#ffffff;letter-spacing:-0.01em;">
                    CineGo <span style="font-weight:500;color:#d6d3d1;font-size:14px;">Đà Nẵng</span>
                  </td>
                  <td align="right">
                    <span style="display:inline-block;background-color:#15803d;color:#ffffff;font-size:12px;font-weight:700;padding:5px 12px;border-radius:999px;">
                      Đặt vé thành công
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Greeting & Booking Code -->
          <tr>
            <td style="padding:26px 28px 18px 28px;">
              <p style="margin:0 0 8px 0;font-size:15px;color:#44403c;">Xin chào <strong>{$name}</strong>,</p>
              <p style="margin:0 0 20px 0;font-size:15px;line-height:1.6;color:#44403c;">
                Cảm ơn bạn đã đặt vé tại <strong>CineGo Đà Nẵng</strong>. Đơn vé của bạn đã được xác nhận thành công với mã vé điện tử dưới đây:
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f8f5ee;border:1.5px dashed #bd2b20;border-radius:10px;">
                <tr>
                  <td align="center" style="padding:18px 16px;">
                    <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#57534e;margin-bottom:6px;">
                      Mã vé điện tử (xuất trình tại quầy)
                    </div>
                    <div style="font-family:Consolas,'Courier New',monospace;font-size:24px;font-weight:800;color:#bd2b20;letter-spacing:0.05em;">
                      {$code}
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Ticket Details -->
          <tr>
            <td style="padding:4px 28px 22px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border-top:1px solid #e7e0d4;">
                <tr>
                  <td style="padding:13px 0;border-bottom:1px solid #e7e0d4;font-size:13px;color:#57534e;width:36%;">Bộ phim</td>
                  <td style="padding:13px 0;border-bottom:1px solid #e7e0d4;font-size:15px;font-weight:700;color:#1c1917;">
                    {$movie}
                    <div style="font-size:12px;font-weight:500;color:#57534e;margin-top:3px;">Độ tuổi {$age} &bull; {$genre} &bull; {$duration} phút</div>
                  </td>
                </tr>
                <tr>
                  <td style="padding:13px 0;border-bottom:1px solid #e7e0d4;font-size:13px;color:#57534e;">Suất chiếu</td>
                  <td style="padding:13px 0;border-bottom:1px solid #e7e0d4;font-size:15px;font-weight:700;color:#bd2b20;">
                    {$showClock} &bull; {$showDate}
                  </td>
                </tr>
                <tr>
                  <td style="padding:13px 0;border-bottom:1px solid #e7e0d4;font-size:13px;color:#57534e;">Phòng chiếu</td>
                  <td style="padding:13px 0;border-bottom:1px solid #e7e0d4;font-size:14px;font-weight:600;color:#1c1917;">{$room}</td>
                </tr>
                <tr>
                  <td style="padding:13px 0;border-bottom:1px solid #e7e0d4;font-size:13px;color:#57534e;">Vị trí ghế</td>
                  <td style="padding:13px 0;border-bottom:1px solid #e7e0d4;font-size:15px;font-weight:800;color:#15803d;">{$seats}</td>
                </tr>
                <tr>
                  <td style="padding:13px 0;border-bottom:1px solid #e7e0d4;font-size:13px;color:#57534e;">Thanh toán</td>
                  <td style="padding:13px 0;border-bottom:1px solid #e7e0d4;font-size:14px;color:#1c1917;">{$payment}</td>
                </tr>
                <tr>
                  <td style="padding:13px 0;border-bottom:1px solid #e7e0d4;font-size:13px;color:#57534e;">Thời gian xuất vé</td>
                  <td style="padding:13px 0;border-bottom:1px solid #e7e0d4;font-size:14px;color:#44403c;">{$bookedAt}</td>
                </tr>
                <tr>
                  <td style="padding:15px 0 4px 0;font-size:14px;font-weight:700;color:#1c1917;">Tổng thanh toán</td>
                  <td style="padding:15px 0 4px 0;font-size:20px;font-weight:800;color:#bd2b20;">{$total}</td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Notice Box -->
          <tr>
            <td style="padding:0 28px 26px 28px;">
              <div style="background-color:#f5f2eb;border-left:4px solid #1c1917;border-radius:6px;padding:14px 16px;font-size:13px;line-height:1.6;color:#44403c;">
                <strong>Lưu ý khi đến rạp:</strong><br>
                &bull; Vui lòng có mặt trước giờ chiếu ít nhất <strong>15 phút</strong> và xuất trình mã vé <strong>{$code}</strong> tại quầy soát vé.<br>
                &bull; Bạn có thể tự hủy vé trực tuyến trong mục <em>Vé của tôi</em> trước giờ chiếu ít nhất <strong>{$cancelHours} giờ</strong>.
              </div>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#1c1917;padding:18px 28px;text-align:center;font-size:12px;line-height:1.6;color:#d6d3d1;">
              <strong>CineGo Đà Nẵng</strong> &bull; Email tự động từ hệ thống đặt vé trực tuyến.<br>
              Vui lòng không trả lời trực tiếp email này. Chúc bạn có buổi xem phim tuyệt vời!
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
HTML;
}

function renderBookingConfirmationEmailText(array $t): string
{
    $cancelHours = (int)round(MIN_MINUTES_BEFORE_SHOWTIME_TO_CANCEL / 60);
    return "CINEGO DA NANG - XAC NHAN DAT VE THANH CONG\n"
        . "==========================================\n"
        . "Xin chao {$t['customer_name']},\n\n"
        . "Don dat ve cua ban da duoc xac nhan:\n"
        . "- Ma ve dien tu: {$t['booking_code']}\n"
        . "- Bo phim: {$t['movie_title']} ({$t['age_rating']} - {$t['duration_minutes']} phut)\n"
        . "- Suat chieu: {$t['start_clock']} - {$t['end_clock']} ngay {$t['show_date']}\n"
        . "- Phong chieu: {$t['room_name']} ({$t['screen_type']})\n"
        . "- Vi tri ghe: {$t['seat_snapshot']}\n"
        . "- Thanh toan: {$t['payment_label']}\n"
        . "- Tong tien: {$t['total_formatted']}\n"
        . "- Xuat ve luc: {$t['booked_at_vi']}\n\n"
        . "Luu y: Vui long co mat truoc gio chieu 15 phut va xuat trinh ma ve tai quay.\n"
        . "Ban co the huy ve truc tuyen truoc gio chieu it nhat {$cancelHours} gio trong muc Ve cua toi.\n\n"
        . "CineGo Da Nang.";
}

/**
 * Mẫu email HTML xác nhận hủy vé thành công.
 */
function renderBookingCancellationEmailHtml(array $t): string
{
    $name        = escapeHtml($t['customer_name']);
    $code        = escapeHtml($t['booking_code']);
    $movie       = escapeHtml($t['movie_title']);
    $showDate    = escapeHtml($t['show_date']);
    $showClock   = escapeHtml($t['start_clock'] . ' – ' . $t['end_clock']);
    $room        = escapeHtml($t['room_name'] . ' (' . $t['screen_type'] . ')');
    $seats       = escapeHtml($t['seat_snapshot']);
    $total       = escapeHtml($t['total_formatted']);
    $cancelledAt = escapeHtml($t['cancelled_at_vi']);

    return <<<HTML
<!DOCTYPE html>
<html lang="vi">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Xác nhận hủy vé {$code}</title>
</head>
<body style="margin:0;padding:0;background-color:#f5f2eb;font-family:'Segoe UI',Arial,Helvetica,sans-serif;color:#1c1917;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#f5f2eb;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background-color:#fffdf8;border:1px solid #e2d9ca;border-radius:14px;overflow:hidden;">
          <!-- Header -->
          <tr>
            <td style="background-color:#1c1917;padding:24px 28px;border-bottom:4px solid #b91c1c;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="font-size:19px;font-weight:800;color:#ffffff;">
                    CineGo <span style="font-weight:500;color:#d6d3d1;font-size:14px;">Đà Nẵng</span>
                  </td>
                  <td align="right">
                    <span style="display:inline-block;background-color:#b91c1c;color:#ffffff;font-size:12px;font-weight:700;padding:5px 12px;border-radius:999px;">
                      Đã hủy vé
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Body -->
          <tr>
            <td style="padding:26px 28px 18px 28px;">
              <p style="margin:0 0 8px 0;font-size:15px;color:#44403c;">Xin chào <strong>{$name}</strong>,</p>
              <p style="margin:0 0 18px 0;font-size:15px;line-height:1.6;color:#44403c;">
                Hệ thống <strong>CineGo Đà Nẵng</strong> xác nhận đơn đặt vé của bạn đã được hủy thành công. Các ghế thuộc đơn này đã được mở trống lại trên sơ đồ phòng chiếu.
              </p>

              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#fef2f2;border:1px solid #fecaca;border-radius:10px;">
                <tr>
                  <td align="center" style="padding:16px;">
                    <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#991b1b;margin-bottom:4px;">
                      Mã vé đã hủy
                    </div>
                    <div style="font-family:Consolas,'Courier New',monospace;font-size:22px;font-weight:800;color:#991b1b;text-decoration:line-through;">
                      {$code}
                    </div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Details -->
          <tr>
            <td style="padding:4px 28px 24px 28px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse;border-top:1px solid #e7e0d4;">
                <tr>
                  <td style="padding:12px 0;border-bottom:1px solid #e7e0d4;font-size:13px;color:#57534e;width:36%;">Bộ phim</td>
                  <td style="padding:12px 0;border-bottom:1px solid #e7e0d4;font-size:14px;font-weight:700;color:#1c1917;">{$movie}</td>
                </tr>
                <tr>
                  <td style="padding:12px 0;border-bottom:1px solid #e7e0d4;font-size:13px;color:#57534e;">Suất chiếu</td>
                  <td style="padding:12px 0;border-bottom:1px solid #e7e0d4;font-size:14px;color:#1c1917;">{$showClock} &bull; {$showDate}</td>
                </tr>
                <tr>
                  <td style="padding:12px 0;border-bottom:1px solid #e7e0d4;font-size:13px;color:#57534e;">Phòng chiếu</td>
                  <td style="padding:12px 0;border-bottom:1px solid #e7e0d4;font-size:14px;color:#1c1917;">{$room}</td>
                </tr>
                <tr>
                  <td style="padding:12px 0;border-bottom:1px solid #e7e0d4;font-size:13px;color:#57534e;">Ghế đã giải phóng</td>
                  <td style="padding:12px 0;border-bottom:1px solid #e7e0d4;font-size:14px;font-weight:700;color:#1c1917;">{$seats}</td>
                </tr>
                <tr>
                  <td style="padding:12px 0;border-bottom:1px solid #e7e0d4;font-size:13px;color:#57534e;">Giá trị đơn vé</td>
                  <td style="padding:12px 0;border-bottom:1px solid #e7e0d4;font-size:14px;font-weight:700;color:#44403c;">{$total}</td>
                </tr>
                <tr>
                  <td style="padding:12px 0;font-size:13px;color:#57534e;">Thời điểm hủy</td>
                  <td style="padding:12px 0;font-size:14px;color:#44403c;">{$cancelledAt}</td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td style="background-color:#1c1917;padding:18px 28px;text-align:center;font-size:12px;line-height:1.6;color:#d6d3d1;">
              <strong>CineGo Đà Nẵng</strong> &bull; Bạn có thể đặt lại suất chiếu khác bất cứ lúc nào.<br>
              Email tự động — vui lòng không trả lời trực tiếp.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>
HTML;
}

function renderBookingCancellationEmailText(array $t): string
{
    return "CINEGO DA NANG - XAC NHAN HUY VE\n"
        . "=================================\n"
        . "Xin chao {$t['customer_name']},\n\n"
        . "Don dat ve cua ban da duoc huy thanh cong va cac ghe da mo trong lai:\n"
        . "- Ma ve da huy: {$t['booking_code']}\n"
        . "- Bo phim: {$t['movie_title']}\n"
        . "- Suat chieu: {$t['start_clock']} - {$t['end_clock']} ngay {$t['show_date']}\n"
        . "- Phong chieu: {$t['room_name']} ({$t['screen_type']})\n"
        . "- Ghe da giai phong: {$t['seat_snapshot']}\n"
        . "- Gia tri don: {$t['total_formatted']}\n"
        . "- Thoi diem huy: {$t['cancelled_at_vi']}\n\n"
        . "Ban co the dat lai suat chieu khac bat cu luc nao tai CineGo Da Nang.";
}
