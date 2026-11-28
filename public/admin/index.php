<?php
/**
 * Stub phục vụ trang Quản trị khi chạy với "-t public" (php -S localhost:8000 -t public).
 * Đọc trực tiếp từ file chuẩn duy nhất ../../admin/index.html để không phải bảo trì 2 bản HTML.
 */
declare(strict_types=1);

$html = (string)file_get_contents(__DIR__ . '/../../admin/index.html');
$html = str_replace('../public/', '../', $html);
$html = str_replace('<script src="../assets/js/api.js', "<script>window.CINEGO_PUBLIC_ROOT = '../';</script>\n    <script src=\"../assets/js/api.js", $html);
$html = preg_replace('/src="admin\.js(\?v=\d+)?"/', 'src="admin.php$1"', $html);

header('Content-Type: text/html; charset=utf-8');
echo $html;
