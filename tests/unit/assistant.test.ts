import { describe, expect, it } from "vitest";
import { plainText, systemPrompt, type AssistantContext } from "@/lib/assistant";

const ctx: AssistantContext = {
  step: 5,
  team: "agency",
  goal: "conversion",
  caseCode: "A5",
  packageCodes: ["A5-T", "A5-V"],
  results: [{ code: "MAP-REPLY", level: "Yếu" }],
};

describe("hướng dẫn cho trợ lý", () => {
  it("cho biết hai gói đang gợi ý và cho phép trả lời câu hỏi về cách nói với khách", () => {
    const p = systemPrompt(ctx, "BỘ CHUẨN MẪU");
    expect(p).toContain("Gói app đang gợi ý: A5-T, A5-V.");
    expect(p).toContain("Yếu: MAP-REPLY.");
    expect(p).toContain("luôn trả lời");
    expect(p).toContain("Không giảm giá");
    expect(p).not.toContain("chọn mục tiêu ở Bước 3");
  });

  it("chỉ có một gói gợi ý vẫn so với gói cùng case, câu mẫu không nêu giá", () => {
    const p = systemPrompt({ ...ctx, packageCodes: ["A5-V"] }, "");
    expect(p).toContain("so gói đó với gói còn lại cùng case");
    expect(p).toContain("không nêu số tiền");
  });

  it("chưa có mục tiêu thì nhắc sale chọn ở Bước 3", () => {
    const p = systemPrompt({ ...ctx, goal: null, caseCode: null, packageCodes: [] }, "");
    expect(p).toContain("Gói app đang gợi ý: chưa có.");
    expect(p).toContain("chọn mục tiêu ở Bước 3");
  });
});

it("bỏ ký hiệu Markdown trong câu trả lời", () => {
  expect(plainText("## Gói\n* **A5-T (Tiết kiệm):** Chăm Map × 2\n")).toBe("Gói\n- A5-T (Tiết kiệm): Chăm Map × 2");
});
