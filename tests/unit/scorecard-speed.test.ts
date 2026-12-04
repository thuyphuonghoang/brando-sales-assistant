import { describe, expect, it } from "vitest";
import { defaultSpeedLevel, pagespeedErrorMessage, parsePagespeed } from "@/lib/pagespeed";
import { applyMeasured, levelToResult } from "@/lib/scorecard";
import { evaluateCriteria } from "@/lib/standard";
import { enforceStatsLibrary } from "@/lib/stats-guard";
import { webResearchSourceLabel } from "@/lib/web-research";
import type { Assessment, Client, Criterion, CriterionResult } from "@/lib/types";

const crit = (code: string, weak = "", mid = "", strong = "", channel = "Website"): Criterion =>
  ({ code, channel, label: code, how: "", weak, mid, strong, note: "" }) as Criterion;

const clientWithSpeed = (mobile: number | null, desktop: number | null) =>
  ({
    id: "c",
    name: "A",
    industry: "Khác",
    inputs: {},
    website: {
      url: "https://a.vn",
      reachable: true,
      https: true,
      mobileScore: mobile,
      speed: { mobile: { score: mobile, lcpMs: 4200 }, desktop: { score: desktop, lcpMs: 1500 } },
      hasViewport: true,
      hasPhone: true,
      hasBooking: false,
      hasMenu: false,
      hasPrices: false,
      hasSchema: false,
      social: {},
      wordCount: 1,
      checkedAt: 0,
    },
  }) as unknown as Client;

describe("PageSpeed", () => {
  it("đọc điểm và LCP", () => {
    const r = parsePagespeed({ lighthouseResult: { categories: { performance: { score: 0.47 } }, audits: { "largest-contentful-paint": { numericValue: 5123.4 } } } });
    expect(r).toEqual({ score: 47, lcpMs: 5123 });
    expect(parsePagespeed({}).score).toBeNull();
  });
  it("ngưỡng mặc định của Google", () => {
    expect(defaultSpeedLevel(95)).toBe("Mạnh");
    expect(defaultSpeedLevel(60)).toBe("Trung bình");
    expect(defaultSpeedLevel(30)).toBe("Yếu");
  });
  it("báo rõ khi thiếu khoá", () => {
    expect(pagespeedErrorMessage(429, false)).toContain("PAGESPEED_API_KEY");
  });
  it("điền WEB-MOBILE và WEB-DESKTOP: sheet không có ngưỡng số thì dùng ngưỡng Google, có thì theo sheet", () => {
    const res = evaluateCriteria([crit("WEB-MOBILE"), crit("WEB-DESKTOP", "< 50", "50 - 79", "> 79")], clientWithSpeed(42, 85));
    expect(res[0]).toMatchObject({ level: "Yếu", source: "Thu thập" });
    expect(res[0].value).toContain("42/100");
    expect(res[1]).toMatchObject({ level: "Mạnh" });
  });
});

describe("ghép số đo vào bảng chấm điểm", () => {
  const row = (item_code: string, result: Assessment["scorecard"][number]["result"], evidence: string) => ({ item_code, label: item_code, weight: 1, result, evidence });
  const m = (code: string, level: CriterionResult["level"], source: CriterionResult["source"], channel = "Website", value?: string): CriterionResult => ({
    code,
    channel,
    label: code,
    level,
    value,
    evidence: "đo",
    source,
  });
  it("số đo thắng phán đoán AI; Trung bình tính là Đạt", () => {
    const out = applyMeasured([row("WEB-MOBILE", "Đạt", "nhanh"), row("MAP-REV", "Chưa đạt", "ít")], [m("WEB-MOBILE", "Yếu", "Thu thập", "Website", "42/100"), m("MAP-REV", "Trung bình", "Thu thập", "Google Maps", "300 review")]);
    expect(out[0].result).toBe("Chưa đạt");
    expect(out[0].evidence).toContain("42/100");
    expect(out[1].result).toBe("Đạt");
    expect(levelToResult("Không rõ")).toBe("Không rõ");
  });
  it("mục Maps không có dữ liệu thì AI không được tự cho Đạt", () => {
    const out = applyMeasured([row("MAP-VERIFY", "Đạt", "Địa điểm đã được xác minh")], [m("MAP-VERIFY", "Không rõ", "Chưa có dữ liệu", "Google Maps")]);
    expect(out[0].result).toBe("Không rõ");
  });
  it("Đạt mà không có căn cứ → Không rõ", () => {
    expect(applyMeasured([row("X", "Đạt", "Không rõ")])[0].result).toBe("Không rõ");
  });
  it("căn cứ giữ được số đo, bản sales sửa không bị lọc số", () => {
    const a = {
      scorecard: [row("WEB-MOBILE", "Chưa đạt", "42/100 (Yếu) — đo"), row("B", "Đạt", "Chủ trả lời 7 review")],
      score: 0,
      competitorComparison: "",
      funnelGap: "TIN",
      funnelReason: "",
      problems: [],
      opportunities: [],
      pitch4T: { tacDung: "", tuongXung: "", tinTuong: "", tangTruong: "" },
      objections: [],
      stats: [],
    } as Assessment;
    const ai = enforceStatsLibrary(a, [], { evidenceNumbers: ["42/100"] });
    expect(ai.scorecard[0].evidence).toContain("42/100");
    expect(ai.scorecard[1].evidence).toBe("Không rõ");
    expect(enforceStatsLibrary(a, [], { evidenceNumbers: "any" }).scorecard[1].evidence).toBe("Chủ trả lời 7 review");
  });
});

describe("nhãn thẻ Tra Google", () => {
  it("ghi đúng nguồn", () => {
    expect(webResearchSourceLabel("serper + gemini-3.5-flash-lite")).toBe("Serper tra Google, Gemini tóm tắt");
    expect(webResearchSourceLabel("serper")).toContain("chưa có Gemini");
  });
});
