import { describe, expect, it } from "vitest";
import { parseCriteria } from "@/lib/sheets-parse";
import { buildScanPrompt, extractJson, parseCompact, parseScanResult } from "@/lib/scan";
import { evaluateCriteria } from "@/lib/standard";
import type { Client, ScanResult } from "@/lib/types";

const criteria = parseCriteria([
  ["Mã", "Kênh", "Chỉ số", "Cách lấy dữ liệu tự động", "Yếu", "Trung bình", "Mạnh", "Ghi chú", "Nguồn"],
  ["MAP-REV", "Google Maps", "Số review", "Google Places API", "< 100", "100 - 500", "> 1.000", "", ""],
  ["FB-FREQ", "Facebook", "Tần suất đăng bài", "Theo dõi Fanpage", "< 3 bài/tuần", "3 - 5 bài/tuần (ổn)", "", "", ""],
  ["TT-FOLLOW", "TikTok", "Người theo dõi", "Hồ sơ TikTok", "< 1.000", "1.000 - 10.000", "> 10.000", "", ""],
  ["MAP-BOOK", "Google Maps", "Nút đặt bàn", "Places API", "Chưa có", "", "Có", "", ""],
]);

function client(scan?: Partial<ScanResult>, typed: Record<string, string> = {}): Client {
  return {
    id: "c1",
    name: "Nhà hàng Đông Phương",
    industry: "F&B",
    inputs: { fanpage: "https://facebook.com/dongphuong", mapsUrl: "https://maps.app.goo.gl/abc" },
    ownerId: "u",
    ownerName: "U",
    collaboratorIds: [],
    teamId: "t",
    status: "research",
    sections: { company_info: {}, online_presence: {}, competitors: {}, industry_notes: {}, meeting_notes: {} },
    business: { criteria: typed },
    place: { placeId: "p", name: "Đông Phương", reviewCount: 50 },
    ...(scan
      ? { scan: { values: {}, unknown: {}, summary: "", problems: [], needsConfirm: [], team: "agency", requestId: "r", pastedAt: 0, pastedBy: "u", pastedByName: "U", ...scan } }
      : {}),
    createdAt: 0,
    updatedAt: 0,
  };
}

const block = (chi: unknown[], extra: Record<string, unknown> = {}) =>
  JSON.stringify({ khach: "Nhà hàng Đông Phương", chi_so: chi, nhan_dinh: "Ít review", van_de: [1, 2, 3].map((i) => ({ van_de: `V${i}`, giai_phap: `G${i}` })), can_sale_xac_nhan: [], ...extra });

describe("đọc số rút gọn", () => {
  it("K, N, M, tr và dấu thập phân kiểu Việt", () => {
    expect(parseCompact("1,2K")).toBe(1200);
    expect(parseCompact("12,5 N")).toBe(12500);
    expect(parseCompact("3.4M")).toBe(3_400_000);
    expect(parseCompact("1.234")).toBe(1234);
    expect(parseCompact("4,6")).toBe(4.6);
    expect(parseCompact(7)).toBe(7);
    expect(parseCompact("không rõ")).toBeUndefined();
  });
});

describe("mẫu lệnh cho Claude", () => {
  it("dặn trùng tên chưa đủ, kèm địa chỉ và điện thoại để đối chiếu", () => {
    const c = client();
    c.place = { ...c.place!, address: "13 Lò Đúc, Hà Nội", phone: "024 1234" };
    const p = buildScanPrompt(c, criteria, "agency");
    expect(p).toContain("Trùng tên chưa đủ là đúng khách");
    expect(p).toContain("địa chỉ 13 Lò Đúc, Hà Nội; điện thoại 024 1234");
  });

  it("có link, checklist của team, skill và khuôn JSON; nền tảng tạm ngừng thì dặn không mở", () => {
    const p = buildScanPrompt(client(), criteria, "agency", ["tiktok"]);
    expect(p).toContain("Nhà hàng Đông Phương");
    expect(p).toContain("https://facebook.com/dongphuong");
    expect(p).toContain("- MAP-REV (Google Maps): Số review.");
    expect(p).toContain("skill doc-facebook");
    expect(p).not.toContain("skill doc-tiktok");
    expect(p).toMatch(/TikTok: ĐANG TẠM NGỪNG/);
    expect(p).toContain('"can_sale_xac_nhan"');
  });
});

describe("kiểm khối kết quả", () => {
  it("lấy JSON trong khối ``` hoặc giữa hai dấu ngoặc", () => {
    expect(extractJson('Đây là kết quả:\n```json\n{"a":1}\n```')).toBe('{"a":1}');
    expect(extractJson('xin chào {"a":{"b":2}} hết')).toBe('{"a":{"b":2}}');
    expect(extractJson("không có gì")).toBeNull();
  });
  it("hợp lệ: đổi số, giữ chữ gốc, gom mục không rõ, cảnh báo mã lạ và mã thiếu", () => {
    const r = parseScanResult(
      block([
        { ma: "map-rev", gia_tri: "1,2K", don_vi: "review" },
        { ma: "FB-FREQ", gia_tri: null, khong_ro: "Trang đòi đăng nhập" },
        { ma: "IG-FREQ", gia_tri: 3 },
      ]),
      criteria,
      "Nhà hàng Đông Phương",
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.result.values["MAP-REV"]).toEqual({ raw: "1,2K", num: 1200, unit: "review" });
    expect(r.result.unknown["FB-FREQ"]).toBe("Trang đòi đăng nhập");
    expect(r.result.problems).toHaveLength(3);
    expect(r.warnings.join(" ")).toContain("IG-FREQ");
    expect(r.warnings.join(" ")).toContain("TT-FOLLOW");
  });
  it("sai cú pháp hoặc thiếu trường thì báo lỗi, không lưu", () => {
    expect(parseScanResult("{khach: 1}", criteria).ok).toBe(false);
    const r = parseScanResult(JSON.stringify({ chi_so: [{ ma: "MAP-REV", gia_tri: 1 }] }), criteria);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.join(" ")).toContain("nhan_dinh");
  });
  it("tên khách khác hồ sơ thì cảnh báo dán nhầm", () => {
    const r = parseScanResult(block([{ ma: "MAP-REV", gia_tri: 5 }], { khach: "Spa Hoa Sen" }), criteria, "Nhà hàng Đông Phương");
    // Sale phải thấy và tích điểm này ở Bước 2.
    expect(r.ok && r.result.needsConfirm[0]).toContain("Spa Hoa Sen");
    expect(r.ok && r.warnings.some((w) => w.includes("dán nhầm"))).toBe(true);
  });
});

describe("chấm Bộ chuẩn với số Claude quét", () => {
  const level = (c: Client, code: string) => evaluateCriteria(criteria, c).find((r) => r.code === code)!;

  it("số Claude quét được ưu tiên hơn số app tự đo, có nhãn Claude quét", () => {
    const r = level(client({ values: { "MAP-REV": { raw: "1,2K", num: 1200 } } }), "MAP-REV");
    expect(r.level).toBe("Mạnh");
    expect(r.source).toBe("Claude quét");
    expect(r.value).toBe("1,2K");
  });
  it("sales nhập vẫn ưu tiên nhất", () => {
    const r = level(client({ values: { "MAP-REV": { raw: "1200", num: 1200 } } }, { "MAP-REV": "50" }), "MAP-REV");
    expect(r.source).toBe("Sales nhập");
    expect(r.level).toBe("Yếu");
  });
  it("Claude ghi mức bằng chữ thì dùng mức đó", () => {
    expect(level(client({ values: { "MAP-BOOK": { raw: "Mạnh" } } }), "MAP-BOOK").level).toBe("Mạnh");
  });
  it("Claude không đọc được thì dùng số app tự đo, không có thì ghi lý do", () => {
    expect(level(client({ unknown: { "MAP-REV": "Maps không tải" } }), "MAP-REV").source).toBe("Thu thập");
    const tt = level(client({ unknown: { "TT-FOLLOW": "TikTok đòi đăng nhập" } }), "TT-FOLLOW");
    expect(tt.level).toBe("Không rõ");
    expect(tt.evidence).toContain("TikTok đòi đăng nhập");
  });
});
