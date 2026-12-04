import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import ExcelJS from "exceljs";
import type { Quote } from "@/lib/types";
import { renderQuotePdf } from "@/server/quote-pdf";
import { renderQuoteXlsx } from "@/server/quote-xlsx";

const quote: Quote = {
  id: "q1",
  clientId: "c1",
  version: 2,
  status: "draft",
  packageName: "Khuyến nghị",
  lines: [
    { code: "GBP-OPT", name: "Tối ưu hồ sơ Google", description: "Chuẩn hoá thông tin, ảnh, danh mục", unit: "gói", quantity: 1, unitPrice: 3_500_000, amount: 3_500_000, priceEffectiveFrom: "2026-01-01" },
    { code: "KOC-VN", name: "KOC review", description: "Giá theo KOC", unit: "video", quantity: 2, unitPrice: 0, amount: 0, priceEffectiveFrom: "2026-01-01" },
  ],
  totals: { subtotal: 3_500_000, discountPercent: 10, discountAmount: 350_000, afterDiscount: 3_150_000, vatPercent: 8, vatAmount: 252_000, total: 3_402_000 },
  showBenefits: true,
  benefits: [{ text: "Tăng khả năng được tìm thấy trên Google Maps." }],
  paymentTerms: "Thanh toán 50% khi ký hợp đồng.",
  timeline: "Triển khai trong 7 ngày.",
  validityDays: 15,
  issueDate: "4/12/2026",
  validUntil: "19/12/2026",
  clientSnapshot: { name: "Cà phê Sài Gòn Xưa & Bạn", industry: "F&B", address: "12 Lê Lợi, Q.1", phone: "0901 234 567" },
  ownerName: "Sales Một",
  ownerEmail: "sales1@brando.vn",
  createdBy: "u1",
  createdAt: Date.now(),
};

describe("Xuất báo giá theo nhận diện BRANDO", () => {
  it("PDF tạo được, có font tiếng Việt nhúng", async () => {
    const buf = await renderQuotePdf(quote);
    expect(buf.subarray(0, 5).toString()).toBe("%PDF-");
    expect(buf.toString("latin1")).toContain("BeVietnamPro");
  });

  it("Excel có đủ hạng mục, số tiền dạng số và tổng cộng", async () => {
    const buf = await renderQuoteXlsx(quote);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf as unknown as ArrayBuffer);
    const ws = wb.worksheets[0];
    const values: unknown[] = [];
    ws.eachRow((row) => row.eachCell((c) => values.push(c.value)));
    expect(values).toContain("Tối ưu hồ sơ Google");
    expect(values).toContain(3_500_000);
    expect(values).toContain("Báo giá riêng");
    expect(values).toContain("TỔNG CỘNG");
    expect(values).toContain(3_402_000);
    expect(values).toContain(-350_000);
    expect(values).toContain("Cà phê Sài Gòn Xưa & Bạn");
  });
});
