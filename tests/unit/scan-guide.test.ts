import { describe, expect, it } from "vitest";
import { clientTeam } from "@/lib/client-team";
import { buildScanPrompt, parseScanResult } from "@/lib/scan";
import { hasGuide, howToRead, platformOf, scanCriteria } from "@/lib/scan-guide";
import { evaluateCriteria } from "@/lib/standard";
import type { Client, Criterion } from "@/lib/types";

// Mã và kênh chép từ tab "Tiêu chí" và "X - Tiêu chí" của Bộ chuẩn (28/12).
const rows = (t: string) =>
  t.trim().split("\n").flatMap((l) => {
    const [channel, codes] = l.trim().split(": ");
    return codes.split(" ").map((code): Criterion => ({ code, channel, label: code, how: "Google Places API", weak: "", mid: "", strong: "", note: "" }) as Criterion);
  });
const AGENCY = rows(`
  Google Maps: MAP-REV MAP-REPLY MAP-POST MAP-NAME MAP-LANG MAP-LOW MAP-VERIFIED MAP-PHOTO MAP-MENU MAP-BOOK MAP-RATING MAP-COMPETE
  Tripadvisor: TRIP-VERIFIED TRIP-RANK TRIP-REV TRIP-PHOTO TRIP-CARE
  Facebook: FB-FREQ FB-ADS FB-STATUS FB-CONTENT
  Instagram: IG-FREQ IG-ADS IG-CONTENT
  Khu vực: AREA
  Website: WEB-SSL WEB-MOBILE WEB-BOOK WEB-MENU WEB-PHONE WEB-SCHEMA WEB-DESKTOP WEB-EXIST
  OTA: OTA-REV`);
const X = rows(`
  Website: WEB-POSTS WEB-BLOG WEB-HEADING WEB-CTA WEB-IMG WEB-STICKY WEB-DMCA WEB-MOBILE WEB-DESKTOP WEB-OUTLINK WEB-DESIGN
  Thương hiệu: ENTITY
  SEO: SEO-DR SEO-AS SEO-TRAFFIC SEO-BACKLINK SEO-BL-RATIO SEO-KW-RANK
  Báo chí: PRESS-BIG PRESS-LOCAL PRESS-RECENT
  Ngân sách: BUDGET-SIGN
  Đối thủ: COMP-PRESS COMP-CHANNELS
  Ngành: LOCAL-NEED
  Google Maps: MAP-REV MAP-POST MAP-VERIFIED MAP-PHOTO`);

const client = (extra: Partial<Client> = {}) =>
  ({ id: "c1", name: "Nha khoa An Tâm", industry: "Nha khoa", inputs: { website: "https://antam.vn", fanpage: "https://facebook.com/antam", tiktok: "https://tiktok.com/@antam" }, business: {}, ...extra }) as unknown as Client;

describe("lệnh quét theo team", () => {
  it("mọi tiêu chí Claude phải đọc đều có nền tảng để mở và cách đọc riêng cho Claude", () => {
    expect([AGENCY.length, X.length]).toEqual([34, 29]);
    expect(scanCriteria([...AGENCY, ...X]).filter((c) => !platformOf(c) || !hasGuide(c.code)).map((c) => c.code)).toEqual([]);
  });

  it("mã mới chưa có hướng dẫn thì đoán nền tảng theo kênh và dùng cách đọc của Bộ chuẩn", () => {
    const c = { ...AGENCY[0], code: "MOI-1", channel: "TikTok", how: "Đếm video" };
    expect(platformOf(c)).toBe("tiktok");
    expect(howToRead(c)).toBe("Đếm video");
  });

  it("Team X quét website, Google, báo chí; không quét Tripadvisor, Instagram, Booking", () => {
    const p = buildScanPrompt(client(), X, "x");
    expect(p).toContain("- Google và báo chí: tìm tên thương hiệu trên Google và Google Tin tức, đối chiếu với https://antam.vn");
    expect(p).not.toContain("skill check-");
    expect(p).toContain("Không mở trang Tripadvisor, Ahrefs, Semrush;");
    expect(p).toContain("- Ahrefs, Semrush qua kết nối: tra tên miền của https://antam.vn");
    for (const code of ["SEO-DR", "SEO-AS", "SEO-TRAFFIC", "SEO-BACKLINK"]) expect(p).toMatch(new RegExp(`^- ${code} .*qua kết nối|^- ${code} .*cùng công cụ`, "m"));
    expect(p).not.toMatch(/ahrefs\.com|semrush\.com|doc-instagram|Booking/);
    expect(p).toMatch(/Chỉ để đối chiếu đúng thương hiệu, không cần quét: .*facebook\.com\/antam/);
    expect(p).toContain("- PRESS-BIG (Báo chí)");
    expect(p).toContain("2 trang đầu Google thường");
    expect(p).toContain("bấm Phân tích lại một lần");
    expect(p).not.toContain("Google Places API");
    expect(p).not.toMatch(/^- (BUDGET-SIGN|SEO-BL-RATIO)/m);
  });

  it("Team Agency quét Maps, mạng xã hội, Booking, Agoda; Tripadvisor để sale nhập tay", () => {
    const p = buildScanPrompt(client(), AGENCY, "agency");
    for (const s of ["- Google Maps:", "- Facebook", "- Instagram", "- Booking, Agoda"]) expect(p).toContain(s);
    expect(p).not.toContain("Google và báo chí");
    expect(p).not.toContain("TRIP-CARE");
  });

  it("tạm ngừng Google thì Team X không mở", () => {
    expect(buildScanPrompt(client(), X, "x", ["google"])).toMatch(/Google và báo chí: ĐANG TẠM NGỪNG/);
  });
});

describe("số SEO lấy qua kết nối", () => {
  const read = (chi_so: unknown[]) => {
    const r = parseScanResult(JSON.stringify({ chi_so, nhan_dinh: "ok", van_de: [] }), [...X, ...AGENCY]);
    if (!r.ok) throw new Error(r.errors.join());
    // Mục app tự tính và Tripadvisor (sale nhập) không bị báo thiếu.
    expect(r.warnings.join()).not.toMatch(/BUDGET-SIGN|SEO-BL-RATIO|TRIP-/);
    const defs = X.map((c) =>
      c.code === "SEO-BL-RATIO" ? { ...c, weak: "> 3", strong: "0 - 3" }
      : c.code === "SEO-DR" ? { ...c, weak: "0 - 10", mid: "11 - 20", strong: "> 20" }
      : c.code === "BUDGET-SIGN" ? { ...c, note: "Phân loại: Có ngân sách, Chưa rõ" } : c,
    );
    return new Map(evaluateCriteria(defs, client({ scan: { ...r.result, team: "x" } as Client["scan"] })).map((x) => [x.code, x]));
  };

  it("chấm theo ngưỡng, app tự tính tỷ lệ backlink và dấu hiệu ngân sách", () => {
    const out = read([
      { ma: "PRESS-BIG", gia_tri: 5 },
      { ma: "SEO-DR", gia_tri: 8, don_vi: "(Ahrefs)" },
      { ma: "SEO-BACKLINK", gia_tri: 2000 },
      { ma: "SEO-TRAFFIC", gia_tri: 500 },
    ]);
    expect(out.get("SEO-DR")).toMatchObject({ level: "Yếu", value: "8 (Ahrefs)", source: "Claude quét" });
    expect(out.get("SEO-BL-RATIO")).toMatchObject({ level: "Yếu", num: 4 });
    expect(out.get("BUDGET-SIGN")!.category).toBe("Có ngân sách");
  });

  it("chưa có kết nối thì ghi chưa đo được, không chấm Yếu", () => {
    const out = read([{ ma: "SEO-DR", gia_tri: null, khong_ro: "chưa đo được, chưa có kết nối Ahrefs" }]);
    expect(out.get("SEO-DR")).toMatchObject({ level: "Không rõ", source: "Chưa có dữ liệu" });
    expect(out.get("SEO-DR")!.evidence).toContain("chưa đo được");
  });
});

it("team admin chọn cho khách đứng trước team của người phụ trách", () => {
  expect(clientTeam({ serviceTeam: "x" }, { serviceTeam: "agency" })).toBe("x");
});
