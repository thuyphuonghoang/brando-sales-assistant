import { describe, expect, it } from "vitest";
import { systemPrompt, type AssistantContext } from "@/lib/assistant";
import { cleanHandbook, docIdFromUrl, formatHits, searchHandbook, splitSections } from "@/lib/handbook";
import { mockHandbookMarkdown } from "@/server/fixtures/handbook";

const doc = () => ({ title: "SOP mẫu", ...splitSections(cleanHandbook(mockHandbookMarkdown)) });

describe("cẩm nang bán hàng", () => {
  it("lấy id từ link Google Docs", () => {
    expect(docIdFromUrl("https://docs.google.com/document/d/1To-zQeEmYGugy8LrFei-EtovDJrlGZQPCLRNd-GPGxs/edit?tab=t.0")).toBe(
      "1To-zQeEmYGugy8LrFei-EtovDJrlGZQPCLRNd-GPGxs",
    );
    expect(docIdFromUrl("https://docs.google.com/spreadsheets/d/abc/edit")).toBeNull();
  });

  it("bỏ ảnh base64, link nội bộ (giữ chữ), ký tự thoát", () => {
    const t = cleanHandbook(mockHandbookMarkdown);
    expect(t).not.toMatch(/base64|docs\.google|\]\(|\\\./);
    expect(t).toContain("Xem file BẢNG GIÁ NỘI BỘ.");
    expect(t).toContain("## 1. Tư vấn khách chưa rõ nhu cầu");
  });

  it("chia theo mục, ghi đường dẫn mục, bỏ mục chiết khấu", () => {
    const { sections, skipped } = doc();
    expect(sections.map((s) => s.path)).toContain("SOP MẪU – DỊCH VỤ GOOGLE MAPS › 2. Xử lý từ chối › b. Về giá");
    expect(skipped).toEqual(["SOP MẪU – DỊCH VỤ GOOGLE MAPS › 3. Chính sách chiết khấu đối tác"]);
    expect(sections.some((s) => /30%/.test(s.text))).toBe(false);
  });

  it("mục dài được cắt thành nhiều đoạn cùng đường dẫn", () => {
    const md = `# A\n\n${Array.from({ length: 40 }, (_, i) => `Dòng ${i} ${"x".repeat(150)}`).join("\n")}`;
    const { sections } = splitSections(md);
    expect(sections.length).toBeGreaterThan(1);
    expect(sections.every((s) => s.path === "A" && s.text.length <= 2800)).toBe(true);
  });

  it("tìm đúng mục cho câu hỏi thật của sale, không phân biệt dấu", () => {
    expect(searchHandbook([doc()], "Khách chê đắt thì nên nói gì?")[0].path).toMatch(/Về giá/);
    expect(searchHandbook([doc()], "Khach khong biet ho dang can gi thi lam sao")[0].path).toMatch(/chưa rõ nhu cầu/);
    expect(searchHandbook([doc()], "thời tiết hôm nay")).toEqual([]);
  });

  it("đoạn gửi trợ lý ghi nguồn; prompt dặn Bộ chuẩn thắng cẩm nang về giá", () => {
    const text = formatHits(searchHandbook([doc()], "khách chê đắt"));
    expect(text).toMatch(/^\[Nguồn: SOP mẫu › .*Về giá\]/);
    const ctx: AssistantContext = { step: 5, team: "agency", goal: null, caseCode: null, packageCodes: [], results: [] };
    const p = systemPrompt(ctx, "BC", text);
    expect(p).toContain("=== CẨM NANG BÁN HÀNG");
    expect(p).toMatch(/nếu cẩm nang ghi khác Bộ chuẩn thì theo Bộ chuẩn/);
    expect(systemPrompt(ctx, "BC")).not.toContain("CẨM NANG BÁN HÀNG");
  });
});
