// Tính tiền báo giá. CHỈ được gọi ở server khi lưu báo giá (client chỉ dùng để xem trước).
import type { PriceItem, QuoteLine, QuoteTotals } from "./types";

/** Làm tròn về đồng (VND không có số lẻ). */
export function roundVnd(n: number): number {
  return Math.round(n);
}

export class PricingError extends Error {}

export function buildLines(
  selected: { code: string; quantity: number; unitPrice?: number }[],
  priceByCode: Map<string, PriceItem>,
): QuoteLine[] {
  return selected.map(({ code, quantity, unitPrice }) => {
    const p = priceByCode.get(code);
    if (!p) throw new PricingError(`Không tìm thấy dịch vụ mã ${code} trong bảng giá`);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      throw new PricingError(`Số lượng không hợp lệ cho ${code}`);
    }
    // Chỉ dịch vụ giá linh hoạt (bảng giá ghi 0) nhận giá sale đã thoả thuận; giá cố định luôn theo bảng giá.
    if (unitPrice != null && p.price !== 0) throw new PricingError(`${p.name} có giá cố định, không nhập giá khác được`);
    if (unitPrice != null && (!Number.isFinite(unitPrice) || unitPrice <= 0)) throw new PricingError(`Giá thoả thuận không hợp lệ cho ${p.name}`);
    const price = unitPrice != null ? roundVnd(unitPrice) : p.price;
    return {
      code: p.code,
      name: p.name,
      description: p.description,
      unit: p.unit,
      quantity,
      unitPrice: price,
      amount: roundVnd(price * quantity),
      priceEffectiveFrom: p.effective_from,
      ...(unitPrice != null ? { agreedPrice: true } : {}),
    };
  });
}

export function computeTotals(lines: QuoteLine[], discountPercent: number, vatPercent: number): QuoteTotals {
  if (discountPercent < 0 || discountPercent > 100) throw new PricingError("Chiết khấu phải từ 0 đến 100%");
  const subtotal = lines.reduce((s, l) => s + l.amount, 0);
  const discountAmount = roundVnd((subtotal * discountPercent) / 100);
  const afterDiscount = subtotal - discountAmount;
  const vatAmount = roundVnd((afterDiscount * vatPercent) / 100);
  return {
    subtotal,
    discountPercent,
    discountAmount,
    afterDiscount,
    vatPercent,
    vatAmount,
    total: afterDiscount + vatAmount,
  };
}

export function formatVnd(n: number): string {
  return new Intl.NumberFormat("vi-VN").format(Math.round(n)) + " ₫";
}

/** Đơn giá 0 = dịch vụ giá linh hoạt (báo giá riêng, sales tự thoả thuận với khách). */
export function flexibleLines(lines: QuoteLine[]): QuoteLine[] {
  return lines.filter((l) => l.unitPrice === 0);
}
