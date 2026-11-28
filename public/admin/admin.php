<?php
/**
 * Stub phục vụ admin.js khi chạy với "-t public".
 * Đọc trực tiếp từ file chuẩn duy nhất ../../admin/admin.js để không bị lệch code giữa 2 nơi.
 */
declare(strict_types=1);

header('Content-Type: application/javascript; charset=utf-8');
readfile(__DIR__ . '/../../admin/admin.js');
