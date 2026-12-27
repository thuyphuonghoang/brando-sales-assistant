import { describe, expect, it } from "vitest";
import { clientTeam } from "@/lib/client-team";
import { buildScanPrompt, parseScanResult } from "@/lib/scan";
import { visibleCatalog } from "@/lib/hidden-criteria";
import { hasGuide, howToRead, platformOf, scanCriteria } from "@/lib/scan-guide";
import { evaluateCriteria, suggestCase } from "@/lib/standard";
import type { CaseDef, Client, Criterion } from "@/lib/types";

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
const X_SHEET = rows(`
  Website: WEB-POSTS WEB-BLOG WEB-HEADING WEB-CTA WEB-IMG WEB-STICKY WEB-DMCA WEB-MOBILE WEB-DESKTOP WEB-OUTLINK WEB-DESIGN
  Thương hiệu: ENTITY
  SEO: SEO-DR SEO-AS SEO-TRAFFIC SEO-BACKLINK SEO-BL-RATIO SEO-KW-RANK
  Báo chí: PRESS-BIG PRESS-LOCAL PRESS-RECENT
  Ngân sách: BUDGET-SIGN
  Đối thủ: COMP-PRESS COMP-CHANNELS
  Ngành: LOCAL-NEED
  Google Maps: MAP-REV MAP-POST MAP-VERIFIED MAP-PHOTO`);
const X = visibleCatalog(X_SHEET, []).criteria;

const client = (extra: Partial<Client> = {}) =>
  ({ id: "c1", name: "Nha khoa An Tâm", industry: "Nha khoa", inputs: { website: "https://antam.vn", fanpage: "https://facebook.com/antam", tiktok: "https://tiktok.com/@antam" }, business: {}, ...extra }) as unknown as Client;

describe("lệnh quét theo team", () => {
  it("mọi tiêu chí Claude phải đọc đều có nền tảng để mở và cách đọc riêng cho Claude", () => {
    expect([AGENCY.length, X_SHEET.length, X.length]).toEqual([34, 29, 24]);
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
    expect(p).toContain("Không mở Tripadvisor, Ahrefs, Semrush.");
    expect(p).not.toMatch(/SEO-(DR|AS|TRAFFIC|BACKLINK)|doc-instagram|Booking/);
    expect(p).toMatch(/Chỉ để đối chiếu đúng thương hiệu, không cần quét: .*facebook\.com\/antam/);
    expect(p).toContain("- PRESS-BIG (Báo chí)");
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

it("dấu hiệu ngân sách tính từ số Claude quét; Tripadvisor và mục tự tính không bị báo thiếu", () => {
  const text = JSON.stringify({ chi_so: [{ ma: "PRESS-BIG", gia_tri: 5 }], nhan_dinh: "ok", van_de: [] });
  const r = parseScanResult(text, [...X, ...AGENCY]);
  if (!r.ok) throw new Error(r.errors.join());
  expect(r.warnings.join()).not.toMatch(/BUDGET-SIGN|TRIP-/);
  const criteria = X.map((c) => (c.code === "BUDGET-SIGN" ? { ...c, note: "Phân loại: Có ngân sách, Chưa rõ" } : c));
  const out = evaluateCriteria(criteria, client({ scan: { ...r.result, team: "x" } as Client["scan"] }));
  expect(out.find((x) => x.code === "BUDGET-SIGN")!.category).toBe("Có ngân sách");
});

describe("ẩn chỉ số Ahrefs, Semrush", () => {
  // Chép từ tab "X - Case" của Bộ chuẩn (28/12).
  const raw = [
    ["X1", "SEO-DR = Yếu; SEO-AS = Yếu; SEO-TRAFFIC = Yếu; WEB-POSTS = Yếu; ENTITY = Yếu; PRESS-LOCAL = Yếu", "Website mới hoặc yếu (DR, AS dưới 10), traffic dưới 1.000/tháng, dưới 100 bài, entity dưới 100. Đối thủ đã có blog."],
    ["X2", "SEO-DR = Yếu; SEO-TRAFFIC = Yếu; MAP-REV < 100; MAP-POST = Yếu; LOCAL-NEED = Có", "Google Maps dưới 100 review, ít đăng bài; website gần như không có traffic."],
    ["X3", "ENTITY = Yếu; PRESS-BIG 0 - 3", ""],
    ["X4", "SEO-DR = Trung bình; SEO-AS = Trung bình; SEO-TRAFFIC > 1000; WEB-POSTS = Mạnh; SEO-BL-RATIO = Mạnh; SEO-KW-RANK = Top 11 - 30", "Website đã đầu tư nội dung, traffic ổn, nhiều từ khóa chính ở trang 2 - 3."],
  ].map(([code, signals, situation]) => ({ code, name: code, signals, situation, group: "", goal: "", variants: [{ code: `${code}-T`, tier: "", fit: "", solution: "", longTerm: "", result: "Tên ra trang 1; DR, AS bắt đầu tăng" }] }) as CaseDef);
  const { cases } = visibleCatalog([], raw);

  it("bỏ khỏi điều kiện case và câu hiện trạng, giữ phần còn lại", () => {
    expect(cases.map((c) => c.signals)).toEqual([
      "WEB-POSTS = Yếu; ENTITY = Yếu; PRESS-LOCAL = Yếu",
      "MAP-REV < 100; MAP-POST = Yếu; LOCAL-NEED = Có",
      "ENTITY = Yếu; PRESS-BIG 0 - 3",
      "WEB-POSTS = Mạnh; SEO-KW-RANK = Top 11 - 30",
    ]);
    expect(cases.map((c) => c.situation)).toEqual([
      "Website mới hoặc yếu, dưới 100 bài, entity dưới 100. Đối thủ đã có blog.",
      "Google Maps dưới 100 review, ít đăng bài.",
      "",
      "Website đã đầu tư nội dung, nhiều từ khóa chính ở trang 2 - 3.",
    ]);
    expect(cases[0].variants![0].result).toBe("Tên ra trang 1");
  });

  const pick = (criteria: Record<string, string>) => {
    const c = client({ business: { criteria } } as Partial<Client>);
    const defs = X.map((x) => (x.code === "MAP-REV" ? { ...x, weak: "< 100", strong: "> 1.000" } : x));
    return suggestCase(cases.filter((x) => x.code !== "X3"), evaluateCriteria(defs, c), c); // mục tiêu SEO: X1, X2, X4
  };
  const newSite = { "WEB-POSTS": "Yếu", ENTITY: "Yếu", "PRESS-LOCAL": "Yếu" };
  it("web mới ra X1, web có nền ra X4", () => {
    expect(pick(newSite).pick).toBe("X1");
    expect(pick({ "WEB-POSTS": "Mạnh", ENTITY: "Mạnh", "PRESS-LOCAL": "Mạnh", "SEO-KW-RANK": "Top 11 - 30" }).pick).toBe("X4");
  });
  it("web và Maps cùng yếu thì X1 hoà X2, app để sale chọn thay vì tự chọn", () => {
    expect(pick({ ...newSite, "MAP-REV": "50", "MAP-POST": "Yếu", "LOCAL-NEED": "Có" })).toMatchObject({ pick: null, reason: "Hoà giữa X1, X2 — cần người chọn." });
  });
  it("chưa biết thứ hạng từ khóa thì không tự chọn X4", () => {
    expect(pick({ "WEB-POSTS": "Mạnh" }).pick).toBeNull();
  });
});

it("team admin chọn cho khách đứng trước team của người phụ trách", () => {
  expect(clientTeam({ serviceTeam: "x" }, { serviceTeam: "agency" })).toBe("x");
});
