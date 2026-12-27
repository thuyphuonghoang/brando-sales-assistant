// Logic của luồng 5 bước: link, mục tiêu, giải pháp, báo giá, theo dõi, Claude trên PC, trợ lý.
import { describe, expect, it } from "vitest";
import { redact } from "@/lib/assistant";
import { reminderFor } from "@/lib/follow-up";
import { caseServes, criterionServes, findingsForGoal, goalFor, pickCase } from "@/lib/goals";
import { detectChannel, parseLinks, rowsToInputs } from "@/lib/links";
import { toPresentation } from "@/lib/present";
import { buildLines, PricingError } from "@/lib/pricing";
import { RUNNER, runnerHealth, runnerSetupPrompt } from "@/lib/runner";
import { parseCases, parseCriteria, parseQuestions } from "@/lib/sheets-parse";
import { needsReview, recommendPackages } from "@/lib/solution";
import { evaluateCriteria } from "@/lib/standard";
import { currentStep } from "@/lib/steps";
import type { Client, FollowUp, PriceItem, StandardPackage } from "@/lib/types";
import { caseRows, criteriaRows, questionRows } from "@/server/fixtures/sheets";

const DAY = 86_400_000;
const NOW = 1_800_000_000_000;
const client = (o: Partial<Client> = {}) => ({ id: "c", name: "Quán Mẫu", industry: "F&B", status: "research", inputs: {}, business: {}, ...o }) as Client;
const criteria = parseCriteria(criteriaRows);
const cases = parseCases(caseRows);
const pkg = (code: string, fixedTotal: number, caseCode = "A1") => ({ code, caseCode, tier: code, items: [], fixedTotal, flexibleCount: 0, autoSend: true }) as unknown as StandardPackage;

describe("Bước 1: link", () => {
  it.each([
    ["https://maps.app.goo.gl/abc", "mapsUrl"],
    ["https://www.google.com/maps/place/x", "mapsUrl"],
    ["m.facebook.com/quan", "fanpage"],
    ["https://www.tiktok.com/@quan", "tiktok"],
    ["https://www.tripadvisor.com.vn/Restaurant", "tripadvisor"],
    ["quancom.vn", "website"],
    ["0312345678", "taxCode"],
    ["https://zalo.me/123", null],
    ["https://notfacebook.com", "website"],
  ])("%s → %s", (v, k) => expect(detectChannel(v)).toBe(k));

  it("tách đoạn dán lẫn chữ, link trùng kênh để sale chọn", () => {
    const rows = parseLinks("Fanpage: facebook.com/a, web đây ạ quan.vn\nfacebook.com/b quan.vn");
    expect(rows).toEqual([
      { value: "facebook.com/a", channel: "fanpage" },
      { value: "quan.vn", channel: "website" },
      { value: "facebook.com/b", channel: null },
    ]);
    expect(rowsToInputs(rows)).toEqual({ fanpage: "facebook.com/a", website: "quan.vn" });
  });
});

describe("Bước 3: mục tiêu", () => {
  it("case theo mục tiêu; mục tiêu của team khác coi như chưa chọn", () => {
    expect(caseServes({ code: "A1", group: "" }, "awareness")).toBe(true);
    expect(caseServes({ code: "A2", group: "" }, "awareness")).toBe(false);
    expect(caseServes({ code: "X3", group: "" }, "brand")).toBe(true);
    expect(caseServes({ code: "M2", group: "Chuyển đổi" }, "awareness")).toBe(false);
    expect(goalFor("x", "awareness")).toBeNull();
  });
  it("cột Mục tiêu trong sheet thắng bảng mặc định", () => {
    expect(criterionServes({ code: "MAP-POST" }, "agency", "conversion")).toBe(false);
    expect(criterionServes({ code: "MAP-POST", goals: "Chuyển đổi" }, "agency", "conversion")).toBe(true);
  });
  it("chưa có mục Mạnh thì lấy Trung bình làm nền; Yếu đứng ở phần cải thiện", () => {
    const c = client({ business: { criteria: { "MAP-REV": "50", "MAP-POST": "Trung bình" } } });
    const f = findingsForGoal(criteria, evaluateCriteria(criteria, c), c, "agency", "awareness");
    expect(f.strengthsAreBase).toBe(true);
    expect(f.strengths.map((r) => r.code)).toEqual(["MAP-POST"]);
    expect(f.weaknesses.map((r) => r.code)).toEqual(["MAP-REV"]);
  });
  it("case khớp nhất nằm ngoài mục tiêu thì không tự chọn, chờ sale quyết", () => {
    const c = client({ business: { criteria: { AREA: "thành phố du lịch", "MAP-REV": "300", "MAP-BOOK": "Yếu" } } });
    const results = evaluateCriteria(criteria, c);
    expect(pickCase(cases, results, c, "awareness")).toMatchObject({ code: null, outside: "M2" });
    expect(pickCase(cases, results, client({ business: { caseCode: "M1" } }), "awareness")).toMatchObject({ code: "M1", chosenBySale: true });
  });
  it("đọc câu hỏi nhu cầu, câu chọn có danh sách trả lời", () => {
    const q = parseQuestions(questionRows);
    expect(q).toHaveLength(3);
    expect(q[0].options).toContain("Thêm khách local");
    expect(q[2].options).toEqual([]);
  });
});

describe("Bước 4 và 5", () => {
  it("hai gói theo ngân sách; thiếu ngân sách thì không tự giảm giá", () => {
    const list = [pkg("C", 40), pkg("A", 10), pkg("B", 20), pkg("K", 5, "A2")];
    expect(recommendPackages(list, "A1", 25).packages.map((p) => p.code)).toEqual(["B", "C"]);
    expect(recommendPackages(list, "A1", 100).packages.map((p) => p.code)).toEqual(["C"]);
    expect(recommendPackages(list, "A1", 5)).toMatchObject({ belowMin: true, packages: [{ code: "A", fixedTotal: 10 }] });
  });
  it("chỉ báo xem lại khi đã lưu và đầu vào đổi", () => {
    expect(needsReview(undefined, "a")).toBe(false);
    expect(needsReview("a", "a")).toBe(false);
    expect(needsReview("a", "b")).toBe(true);
  });
  it("giá thoả thuận chỉ nhận cho dịch vụ giá linh hoạt", () => {
    const m = new Map([
      ["F", { code: "F", name: "Cố định", price: 100 } as PriceItem],
      ["L", { code: "L", name: "Linh hoạt", price: 0 } as PriceItem],
    ]);
    expect(buildLines([{ code: "L", quantity: 2, unitPrice: 50 }], m)[0]).toMatchObject({ amount: 100, agreedPrice: true });
    expect(() => buildLines([{ code: "F", quantity: 1, unitPrice: 1 }], m)).toThrow(PricingError);
  });
  it("trang trình bày: có giải pháp khi đã kiểm, bỏ câu sale thêm có số không nguồn", () => {
    const c = client({
      business: { goal: "awareness", caseCode: "M1", budget: 123456, criteria: { "MAP-REV": "50" }, solution: { cause: "1. Chưa xin đánh giá\n2. Sẽ tăng 300%", basis: "" } },
    });
    const catalog = { criteria, cases, packages: [], prices: [], stats: [], team: "agency" as const };
    const p = toPresentation(c, null, catalog);
    expect(p.solution.find((x) => x.label === "Nguyên nhân")?.lines).toEqual(["Chưa xin đánh giá"]);
    expect(JSON.stringify(p)).not.toContain("123456");
    const pending = { ...c, scan: { requestId: "r1", auto: true, needsConfirm: [], values: {}, unknown: {}, problems: [] } } as unknown as Client;
    expect(toPresentation(pending, null, catalog).solution).toEqual([]);
  });
  const f = (o: Partial<FollowUp>) => ({ state: "sent", version: 1, updatedAt: NOW, expiresAt: NOW + 15 * DAY, ...o }) as FollowUp;
  it("nhắc sale: 3 ngày im lặng, còn 2 ngày hiệu lực, đến hẹn; chốt rồi thì thôi", () => {
    expect(reminderFor(f({}), NOW + 2 * DAY)).toBeNull();
    expect(reminderFor(f({}), NOW + 3 * DAY)?.text).toContain("3 ngày chưa cập nhật");
    expect(reminderFor(f({}), NOW + 13 * DAY)?.text).toContain("còn 2 ngày");
    expect(reminderFor(f({ nextAt: NOW + DAY }), NOW + DAY)).toMatchObject({ urgent: true });
    expect(reminderFor(f({ state: "won" }), NOW + 30 * DAY)).toBeNull();
  });
  it("mở hồ sơ vào đúng bước cần làm", () => {
    expect(currentStep(client())).toBe(1);
    expect(currentStep(client({ inputs: { website: "a.vn" } }))).toBe(2);
    expect(currentStep(client({ inputs: { website: "a.vn" }, business: { criteria: { "MAP-REV": "5" } } }))).toBe(3);
    expect(currentStep(client({ status: "quoted" }))).toBe(5);
  });
});

describe("Claude trên PC", () => {
  it("nhịp 5 phút, xong việc thì 1 phút; im lặng quá 15 phút thì báo", () => {
    expect([RUNNER.idleMs, RUNNER.afterDoneMs]).toEqual([300_000, 60_000]);
    const s = { lastCheckAt: NOW };
    expect(runnerHealth(null, NOW, false, false)).toBe("never");
    expect(runnerHealth(s, NOW + 6 * 60_000, false, false)).toBe("ok");
    expect(runnerHealth(s, NOW + 20 * 60_000, false, false)).toBe("silent");
    expect(runnerHealth(s, NOW + 20 * 60_000, false, true)).toBe("working");
    expect(runnerHealth(s, NOW, true, false)).toBe("paused");
  });
  it("lệnh cài đặt dùng đúng chữ trên trang và không vượt kiểm tra của nền tảng", () => {
    const p = runnerSetupPrompt("https://app.test/runner");
    for (const t of ["https://app.test/runner", "mỗi 5 phút", "chờ 1 phút", "Xem Hàng chờ", "Nộp kết quả", "Không quét được", "KHÔNG CÓ VIỆC", "ĐANG TẠM DỪNG", "CÓ VIỆC", "không tìm cách vượt qua"]) expect(p).toContain(t);
  });
});

it("trợ lý: che tên, link, số điện thoại, email trước khi gửi ra ngoài", () => {
  const out = redact("quán mẫu, gọi 0901 234 567, a@b.vn, https://quan.vn/x, chị Lan", client({ business: { decisionMaker: "chị Lan" } }));
  expect(out).toBe("[khách], gọi [số điện thoại], [email] [link] [khách]");
});
