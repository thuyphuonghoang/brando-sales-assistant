import { describe, expect, it } from "vitest";
import { parseCases, parseCriteria } from "@/lib/sheets-parse";
import { dfsError, domainOf, parseBacklinksSummary, parseRankOverview, seoNumber, type SeoMetrics } from "@/lib/seo-metrics";
import { evaluateCriteria, suggestCase } from "@/lib/standard";
import type { Client } from "@/lib/types";

describe("DataForSEO: đọc kết quả", () => {
  it("lấy domain từ link website", () => {
    expect(domainOf("https://www.SpaHoaMai.vn/gioi-thieu?x=1")).toBe("spahoamai.vn");
    expect(domainOf("spahoamai.vn")).toBe("spahoamai.vn");
    expect(domainOf("")).toBeNull();
    expect(domainOf("khong co")).toBeNull();
  });

  it("đọc Backlinks summary và Labs domain rank overview", () => {
    const ok = { status_code: 20000, tasks: [{ status_code: 20000, result: [{ rank: 14, backlinks: 2100, referring_domains: 60, backlinks_spam_score: 9 }] }] };
    expect(parseBacklinksSummary(ok)).toEqual({ rank: 14, backlinks: 2100, referringDomains: 60, spamScore: 9 });
    const labs = { tasks: [{ status_code: 20000, result: [{ items: [{ metrics: { organic: { etv: 812.6, count: 150, pos_1: 2, pos_2_3: 3, pos_4_10: 5 } } }] }] }] };
    expect(parseRankOverview(labs)).toEqual({ traffic: 813, keywords: 150, top10: 10 });
    // Website mới chưa có từ khóa nào → traffic 0, không phải "không rõ".
    expect(parseRankOverview({ tasks: [{ status_code: 20000, result: [{ items: [] }] }] })).toEqual({ traffic: 0, keywords: 0, top10: 0 });
    expect(parseRankOverview({ tasks: [{ status_code: 20000, result: null }] })).toBeNull();
  });

  it("báo lỗi dễ hiểu", () => {
    expect(dfsError({ status_code: 20000, tasks: [{ status_code: 20000 }] })).toBeNull();
    expect(dfsError({ status_code: 40100, status_message: "You are not authorized" })).toMatch(/DATAFORSEO_LOGIN/);
    expect(dfsError({ status_code: 20000, tasks: [{ status_code: 40204, status_message: "Access denied. Visit Plans and Subscriptions" }] })).toMatch(/Backlinks API/);
    expect(dfsError({ status_code: 40210, status_message: "Insufficient funds" })).toMatch(/nạp thêm/);
  });

  it("số tự đo theo mã tiêu chí; lỗi toàn phần thì không dùng", () => {
    const m: SeoMetrics = { domain: "a.vn", rank: 8, backlinks: 2000, traffic: 500, checkedAt: 1 };
    expect(seoNumber("SEO-DR", m)).toBe(8);
    expect(seoNumber("SEO-AS", m)).toBe(8);
    expect(seoNumber("SEO-TRAFFIC", m)).toBe(500);
    expect(seoNumber("SEO-BACKLINK", m)).toBe(2000);
    expect(seoNumber("SEO-DR", { ...m, rank: undefined })).toBeUndefined();
    expect(seoNumber("SEO-DR", { ...m, error: "x" })).toBeUndefined();
  });
});

const criteria = parseCriteria([
  ["Mã", "Kênh", "Chỉ số", "Cách lấy dữ liệu", "Yếu", "Trung bình", "Mạnh", "Ghi chú", "Nguồn", "Tính điểm", "Trọng số", "Ai nhập"],
  ["SEO-DR", "SEO", "DR", "", "0 - 10", "11 - 20", "> 20", "", "", "", "", "Sales nhập"],
  ["SEO-AS", "SEO", "AS", "", "0 - 10", "11 - 20", "> 20", "", "", "", "", "Sales nhập"],
  ["SEO-TRAFFIC", "SEO", "Traffic", "", "< 1000", "1000 - 10000", "> 10000", "", "", "", "", "Sales nhập"],
  ["SEO-BACKLINK", "SEO", "Backlink", "", "", "", "", "", "", "Không", "", "Sales nhập"],
  ["SEO-BL-RATIO", "SEO", "Backlink / traffic", "", "> 3", "", "0 - 3", "", "", "Không", "", "Tự động"],
  ["SEO-KW-RANK", "SEO", "Thứ hạng", "", "", "", "", "Phân loại: Ngoài top 30, Top 11 - 30, Top 10", "", "Không", "", "Sales nhập"],
]);
const cases = parseCases([
  ["Mã case", "Trường hợp", "Mức ngân sách", "Điều kiện nhận diện (theo tab X - Tiêu chí)", "Phù hợp khi"],
  ["X1", "Chung cho case", "", "SEO-DR = Yếu; SEO-TRAFFIC = Yếu", "Website mới"],
  ["X4", "Chung cho case", "", "SEO-TRAFFIC > 10000", "Website mạnh"],
]);

function client(seoMetrics: SeoMetrics | null, typed: Record<string, string> = {}): Client {
  return {
    id: "c1",
    name: "Spa Hoa Mai",
    industry: "Spa",
    inputs: { website: "a.vn" },
    ownerId: "u",
    ownerName: "U",
    collaboratorIds: [],
    teamId: "default",
    status: "research",
    sections: {} as Client["sections"],
    business: { criteria: typed },
    seoMetrics,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe("DataForSEO: chấm tiêu chí SEO Team X", () => {
  const m: SeoMetrics = { domain: "a.vn", rank: 8, backlinks: 2000, referringDomains: 45, spamScore: 12, traffic: 500, keywords: 120, top10: 6, checkedAt: 1 };

  it("tự điền DR, AS, traffic, backlink và tính tỉ lệ backlink / traffic", () => {
    const r = new Map(evaluateCriteria(criteria, client(m)).map((x) => [x.code, x]));
    expect(r.get("SEO-DR")).toMatchObject({ level: "Yếu", num: 8, source: "Thu thập" });
    expect(r.get("SEO-AS")).toMatchObject({ level: "Yếu", num: 8 });
    expect(r.get("SEO-TRAFFIC")).toMatchObject({ level: "Yếu", num: 500 });
    expect(r.get("SEO-BACKLINK")?.value).toContain("45 domain");
    expect(r.get("SEO-BL-RATIO")).toMatchObject({ level: "Yếu", value: "4 backlink / 1 traffic" });
    expect(r.get("SEO-BL-RATIO")?.evidence).toContain("DataForSEO");
    expect(r.get("SEO-KW-RANK")?.level).toBe("Không rõ");
  });

  it("sales nhập số Ahrefs thì ghi đè; thiếu khoá thì như cũ", () => {
    const r = new Map(evaluateCriteria(criteria, client(m, { "SEO-DR": "25", "SEO-TRAFFIC": "1000" })).map((x) => [x.code, x]));
    expect(r.get("SEO-DR")).toMatchObject({ level: "Mạnh", source: "Sales nhập" });
    expect(r.get("SEO-BL-RATIO")).toMatchObject({ value: "2 backlink / 1 traffic" });
    expect(r.get("SEO-BL-RATIO")?.evidence).toContain("sales nhập và DataForSEO");
    const none = new Map(evaluateCriteria(criteria, client(null)).map((x) => [x.code, x]));
    expect(none.get("SEO-DR")?.level).toBe("Không rõ");
    // Chỉ có traffic (chưa bật Backlinks API): traffic vẫn tự điền.
    const half = new Map(evaluateCriteria(criteria, client({ domain: "a.vn", traffic: 20000, backlinksError: "x", checkedAt: 1 })).map((x) => [x.code, x]));
    expect(half.get("SEO-TRAFFIC")?.level).toBe("Mạnh");
    expect(half.get("SEO-DR")?.level).toBe("Không rõ");
  });

  it("nhận diện case từ số DataForSEO", () => {
    const c = client(m);
    expect(suggestCase(cases, evaluateCriteria(criteria, c), c).pick).toBe("X1");
    const big = client({ ...m, rank: 30, traffic: 20000 });
    expect(suggestCase(cases, evaluateCriteria(criteria, big), big).candidates.find((x) => x.code === "X4")?.matched).toContain("SEO-TRAFFIC > 10000");
  });
});
