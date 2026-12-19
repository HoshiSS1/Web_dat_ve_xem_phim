<?php
// includes/pricing_service.php
// =========================================================================
// TOÀN BỘ CÔNG THỨC TÍNH GIÁ VÉ & TỔNG TIỀN THANH TOÁN
// Cả màn hình chọn ghế, modal thanh toán và lúc lưu Database đều dùng chung file này.
// =========================================================================

declare(strict_types=1);

require_once __DIR__ . '/config.php';
require_once __DIR__ . '/helpers.php';

/**
 * 1. Tính đơn giá của 1 ghế theo loại ghế (standard/vip/couple) và khung giờ chiếu
 */
function calculatePrice(PDO $pdo, string $seatType, string $startTime, float $basePrice = 65000.0): float
{
    $timeSlot = getTimeSlotFromDateTime($startTime);

    // Tra bảng giá price_rules trong Database
    $stmt = $pdo->prepare('
        SELECT price
        FROM price_rules
        WHERE seat_type = :seat_type AND time_slot = :time_slot
        LIMIT 1
    ');
    $stmt->execute([
        ':seat_type' => $seatType,
        ':time_slot' => $timeSlot,
    ]);
    $priceVal = $stmt->fetchColumn();

    if ($priceVal !== false) {
        $unitPrice = (float)$priceVal;
    } else {
        // Giá dự phòng nếu bảng price_rules chưa có dòng tương ứng
        $unitPrice = match ($seatType) {
            'vip'    => $basePrice + 15000.0,
            'couple' => $basePrice * 2.0,
            default  => $basePrice,
        };
    }

    // Cộng phụ thu mỗi ghế (nếu có cấu hình trong includes/config.php)
    return $unitPrice + (float)SEAT_EXTRA_SURCHARGE;
}

/**
 * 2. Lấy bảng giá 3 loại ghế cho 1 suất chiếu (dùng để hiển thị chú thích giá)
 */
function calculateShowtimeSeatPrices(PDO $pdo, string $startTime, float $basePrice = 65000.0): array
{
    $timeSlot = getTimeSlotFromDateTime($startTime);
    $timeSlotLabel = getTimeSlotLabel($timeSlot);

    return [
        'time_slot'       => $timeSlot,
        'time_slot_label' => $timeSlotLabel,
        'prices'          => [
            'standard' => calculatePrice($pdo, 'standard', $startTime, $basePrice),
            'vip'      => calculatePrice($pdo, 'vip', $startTime, $basePrice),
            'couple'   => calculatePrice($pdo, 'couple', $startTime, $basePrice),
        ],
    ];
}

/**
 * 3. Công thức tính TỔNG TIỀN THANH TOÁN cho 1 đơn đặt vé
 *    Đầu vào: mảng đơn giá các ghế đã chọn (VD: [65000, 80000])
 *    Đầu ra:  chi tiết tiền vé, phí dịch vụ, giảm giá, VAT và tổng tiền cuối cùng
 */
function calculateOrderSummary(array $seatPrices): array
{
    // Bước 1: Tổng tiền các ghế đã chọn
    $subtotal = 0.0;
    foreach ($seatPrices as $price) {
        $subtotal += (float)$price;
    }

    // Bước 2: Phí dịch vụ theo đơn (chỉ tính khi có ít nhất 1 ghế)
    $serviceFee = count($seatPrices) > 0 ? (float)BOOKING_SERVICE_FEE : 0.0;

    // Bước 3: Giảm giá theo % (nếu BOOKING_DISCOUNT_PERCENT > 0)
    $discountAmount = round($subtotal * ((float)BOOKING_DISCOUNT_PERCENT / 100.0));

    // Bước 4: Thuế VAT theo % (nếu BOOKING_VAT_PERCENT > 0)
    $beforeVat = max(0.0, $subtotal + $serviceFee - $discountAmount);
    $vatAmount = round($beforeVat * ((float)BOOKING_VAT_PERCENT / 100.0));

    // Bước 5: Tổng tiền khách phải thanh toán cuối cùng
    $totalAmount = $beforeVat + $vatAmount;

    return [
        'subtotal'        => $subtotal,
        'service_fee'     => $serviceFee,
        'discount_amount' => $discountAmount,
        'vat_amount'      => $vatAmount,
        'total_amount'    => $totalAmount,
    ];
}
