// Cấu hình nghiệp vụ dùng chung (client + server). Giá trị lấy từ biến môi trường NEXT_PUBLIC_*
// để đổi mà không cần sửa code.

function num(v: string | undefined, fallback: number): number {
  const n = Number(v);
  return Number.isFinite(n) && v !== undefined && v !== "" ? n : fallback;
}

export const appConfig = {
  /** Chiết khấu (%) vượt ngưỡng này → báo giá chuyển "Chờ duyệt". */
  discountApprovalThreshold: num(process.env.NEXT_PUBLIC_DISCOUNT_APPROVAL_THRESHOLD, 10),
  /** VAT mặc định (%). */
  vatPercent: num(process.env.NEXT_PUBLIC_VAT_PERCENT, 8),
  /** Số ngày hiệu lực của báo giá. */
  quoteValidityDays: num(process.env.NEXT_PUBLIC_QUOTE_VALIDITY_DAYS, 15),
  /** Thời gian khoá mềm một field khi có người đang sửa. */
  fieldLockMs: 60_000,
  /** Nhịp cập nhật presence. */
  presenceHeartbeatMs: 20_000,
  presenceStaleMs: 45_000,
  defaultPaymentTerms:
    process.env.NEXT_PUBLIC_DEFAULT_PAYMENT_TERMS ||
    "Thanh toán 50% khi ký hợp đồng, 50% còn lại khi nghiệm thu từng giai đoạn.",
  defaultTimeline:
    process.env.NEXT_PUBLIC_DEFAULT_TIMELINE ||
    "Triển khai trong vòng 7 ngày làm việc kể từ khi ký hợp đồng.",
};
