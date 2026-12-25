import { describe, expect, it } from "vitest";
import { classifyPress, competitorPress, localNeed, pressTier, socialProfiles } from "@/lib/brand-signals";
import { parseCases, parseCriteria } from "@/lib/sheets-parse";
import {
  countCtas,
  countHeadings,
  countPosts,
  dofollowOutCount,
  hasBlogSection,
  hasDmca,
  imageUrls,
  parseSitemap,
  stickyHint,
  type SiteSeo,
} from "@/lib/site-seo";
import { evaluateCriteria, suggestCase } from "@/lib/standard";
import type { Client } from "@/lib/types";
import type { BrandSignals } from "@/lib/brand-signals";

describe("khám website Team X", () => {
  it("đọc sitemap index và đếm bài viết theo sitemap con + đường dẫn", () => {
    const index = `<?xml version="1.0"?><sitemapindex><sitemap><loc>https://a.vn/post-sitemap.xml</loc></sitemap><sitemap><loc>https://a.vn/page-sitemap.xml</loc></sitemap></sitemapindex>`;
    expect(parseSitemap(index)).toEqual({ pages: [], sitemaps: ["https://a.vn/post-sitemap.xml", "https://a.vn/page-sitemap.xml"] });
    const posts = parseSitemap(`<urlset><url><loc>https://a.vn/mon-ngon</loc></url><url><loc><![CDATA[https://a.vn/an-gi]]></loc></url></urlset>`).pages;
    expect(posts).toEqual(["https://a.vn/mon-ngon", "https://a.vn/an-gi"]);
    expect(
      countPosts([
        { sitemap: "https://a.vn/post-sitemap.xml", pages: posts },
        { sitemap: "https://a.vn/sitemap.xml", pages: ["https://a.vn/", "https://a.vn/tin-tuc/khai-truong", "https://a.vn/2025/03/uu-dai", "https://a.vn/lien-he"] },
        { sitemap: "https://a.vn/page-sitemap.xml", pages: ["https://a.vn/blog/x"] },
      ]),
    ).toEqual({ posts: 4, total: 7 });
  });

  it("heading, CTA, ảnh, DMCA, link dofollow, menu cố định, blog", () => {
    const html = `<html><head><style>.site-header { position: sticky; top: 0 }</style><script>var h='<h1>';</script></head><body>
      <header class="site-header"><nav><a href="/tin-tuc">Tin tức</a></nav></header>
      <h1>Spa Hoa</h1><h2>Dịch vụ</h2>
      <a href="tel:0901234567">Gọi</a><a href="https://zalo.me/0901">Zalo</a><button>Đặt lịch ngay</button>
      <img src="/a.jpg"><img data-src="https://cdn.x.vn/b.png" src="data:image/gif;base64,AA"><img src="data:image/png;base64,BB">
      <a href="https://partner.vn/x">Đối tác</a><a rel="nofollow" href="https://ads.vn">Ads</a><a href="https://www.a.vn/p">Trang mình</a>
      <a href="https://www.dmca.com/Protection/Status.aspx?ID=1"><img src="https://images.dmca.com/badge.png"></a></body></html>`;
    expect(countHeadings(html)).toEqual({ h1: 1, h2: 1 });
    expect(countCtas(html)).toEqual({ count: 3, kinds: ["Gọi điện", "Zalo", "Đặt lịch / đặt bàn"] });
    expect(imageUrls(html, "https://a.vn/")).toEqual(["https://a.vn/a.jpg", "https://cdn.x.vn/b.png", "https://images.dmca.com/badge.png"]);
    expect(hasDmca(html)).toBe(true);
    expect(dofollowOutCount(html, "a.vn")).toBe(3); // zalo.me, partner.vn, dmca.com (ads.vn có nofollow, a.vn là của mình)
    expect(stickyHint(html)).toBe(true);
    expect(hasBlogSection(html)).toBe(true);
    expect(stickyHint("<header class='top'></header>")).toBe(false);
    expect(hasBlogSection("<a href='/lien-he'>Liên hệ</a>", ["https://a.vn/dich-vu"])).toBe(false);
  });
});

const hoaMai = { names: ["Spa Hoa Mai"], address: "5 Lê Lợi, Vĩnh Ninh, Huế, Việt Nam", phone: "+84 901 234 567", channels: ["https://facebook.com/spahoamai/"] };

describe("tín hiệu thương hiệu (Serper)", () => {
  it("phân loại báo lớn / báo tỉnh, chỉ tính bài có đúng tên", () => {
    expect(pressTier("https://vnexpress.net/abc")).toBe("big");
    expect(pressTier("https://baoquangninh.vn/abc")).toBe("local");
    const r = classifyPress(
      [
        { title: "Spa Hoa Mai khai trương tại 5 Lê Lợi", link: "https://vnexpress.net/1", source: "VnExpress" },
        { title: "Chuyện làng", snippet: "ghé SPA HOA MAI, đặt lịch 0901 234 567", link: "https://baothainguyen.vn/2" },
        { title: "Spa khác", link: "https://dantri.com.vn/3" },
        { title: "Spa Hoa Mai khai trương", link: "https://vnexpress.net/1" },
      ],
      hoaMai,
    );
    expect(r.big.map((h) => h.url)).toEqual(["https://vnexpress.net/1"]);
    expect(r.local.map((h) => h.url)).toEqual(["https://baothainguyen.vn/2"]);
  });

  it("đếm hồ sơ mạng xã hội, báo đối thủ, ngành cần khách local", () => {
    const p = socialProfiles(
      [
        { title: "Spa Hoa Mai | Facebook", link: "https://www.facebook.com/spahoamai" },
        { title: "spahoamai (@spahoamai) TikTok", link: "https://www.tiktok.com/@spahoamai", snippet: "5 Lê Lợi, Huế" },
        { title: "Spa Hoa Mai | Instagram", link: "https://instagram.com/hoamai.hn", snippet: "Spa tại Hà Nội" },
        { title: "Spa Hoa Mai", link: "https://spahoamai.vn" },
        { title: "Người khác | Instagram", link: "https://instagram.com/khac" },
      ],
      hoaMai,
    );
    expect(p.profiles.map((x) => x.site)).toEqual(["Facebook", "TikTok"]);
    expect(p.unsure).toMatchObject([{ source: "Instagram", kind: "social" }]);
    expect(competitorPress([{ title: "Spa Lan khai trương 9 Trần Phú", link: "https://soha.vn/1" }, { title: "Tin khác", link: "https://soha.vn/2" }, { title: "Spa Cúc giảm giá", link: "https://soha.vn/3" }], [{ names: ["Spa Lan"], address: "9 Trần Phú, Huế" }, { names: ["Spa Cúc"] }])).toMatchObject({
      hits: [{ competitor: "Spa Lan" }],
      unsure: [{ url: "https://soha.vn/3" }],
    });
    expect(localNeed({ category: "Nha khoa" })).toEqual({ need: true, kind: "Nha khoa" });
    expect(localNeed({ category: "Công ty phần mềm" })?.need).toBe(false);
    expect(localNeed({})).toBeNull();
  });
});

// Trích từ tab X - Tiêu chí và X - Case (7/12/2026).
const xCriteria = parseCriteria([
  ["Mã", "Kênh", "Chỉ số", "Cách lấy dữ liệu", "Yếu", "Trung bình", "Mạnh", "Ghi chú", "Nguồn", "Tính điểm", "Trọng số", "Ai nhập"],
  ["WEB-POSTS", "Website", "Số bài viết", "", "< 100", "", "> 100", "", "", "", "", "Tự động"],
  ["WEB-BLOG", "Website", "Blog", "", "Chưa có", "", "Có", "", "", "", "", "Tự động"],
  ["WEB-HEADING", "Website", "Heading", "", "Thiếu H1 hoặc nhiều H1", "", "Mỗi trang có 1 H1 và có H2", "", "", "", "", "Tự động"],
  ["WEB-CTA", "Website", "CTA", "", "0 - 1", "", "> 1", "", "", "", "", "Tự động"],
  ["WEB-IMG", "Website", "Ảnh lỗi", "", "Có ảnh lỗi", "", "Không có ảnh lỗi", "", "", "", "", "Tự động"],
  ["WEB-DMCA", "Website", "DMCA", "", "Chưa đăng ký", "", "Đã đăng ký", "", "", "", "", "Tự động"],
  ["ENTITY", "Thương hiệu", "Entity", "", "< 100", "100 - 400", "> 400", "", "", "", "", "Gợi ý"],
  ["SEO-DR", "SEO", "DR", "", "0 - 10", "11 - 20", "> 20", "", "", "", "", "Sales nhập"],
  ["SEO-TRAFFIC", "SEO", "Traffic", "", "< 1000", "1000 - 10000", "> 10000", "", "", "", "", "Sales nhập"],
  ["SEO-BACKLINK", "SEO", "Backlink", "", "", "", "", "", "", "Không", "", "Sales nhập"],
  ["SEO-BL-RATIO", "SEO", "Backlink / traffic", "", "> 3", "", "0 - 3", "", "", "Không", "", "Tự động"],
  ["PRESS-BIG", "Báo chí", "Báo lớn", "", "0", "1 - 3", "> 3", "", "", "", "", "Gợi ý"],
  ["PRESS-LOCAL", "Báo chí", "Báo tỉnh", "", "0", "1 - 5", "> 5", "", "", "", "", "Gợi ý"],
  ["BUDGET-SIGN", "Ngân sách", "Khả năng chi trả", "", "", "", "", "Phân loại: Có ngân sách, Chưa rõ", "", "Không", "", "Tự động"],
  ["COMP-PRESS", "Đối thủ", "Đối thủ có báo", "", "", "", "", "Phân loại: Có, Không", "", "Không", "", "Gợi ý"],
  ["LOCAL-NEED", "Ngành", "Cần khách local", "", "", "", "", "Phân loại: Có, Không. Ví dụ: spa", "", "Không", "", "Gợi ý"],
]);

const xCases = parseCases([
  ["Mã case", "Trường hợp", "Mức ngân sách", "Điều kiện nhận diện (theo tab X - Tiêu chí)", "Phù hợp khi"],
  ["X1", "Chung cho case", "", "SEO-DR = Yếu; SEO-TRAFFIC = Yếu; WEB-POSTS = Yếu; ENTITY = Yếu; PRESS-LOCAL = Yếu", "Website mới"],
  ["X3", "Chung cho case", "", "ENTITY = Yếu; PRESS-BIG 0 - 3", "Thương hiệu"],
]);

const seo: SiteSeo = {
  postCount: 12,
  sitemapUrls: 30,
  hasBlog: true,
  pagesChecked: 6,
  headingIssues: [{ url: "https://a.vn/lien-he", h1: 0, h2: 2 }],
  ctaCount: 3,
  ctaKinds: ["Gọi điện", "Zalo"],
  imagesChecked: 10,
  brokenImages: [],
  dmca: false,
  dofollowOut: 1,
  sticky: true,
};
const brand: BrandSignals = {
  query: "Spa Hoa Mai",
  pressBig: [],
  pressLocal: [],
  socialProfiles: [{ site: "Facebook", url: "https://facebook.com/x" }],
  competitorPress: [{ title: "Spa Lan", url: "https://soha.vn/1", source: "Soha", competitor: "Spa Lan" }],
  checkedAt: 1,
};
function xClient(criteria: Record<string, string> = {}): Client {
  return {
    id: "c1",
    name: "Spa Hoa Mai",
    industry: "Spa, làm đẹp",
    inputs: { website: "a.vn" },
    ownerId: "u",
    ownerName: "U",
    collaboratorIds: [],
    teamId: "default",
    status: "research",
    sections: {} as Client["sections"],
    business: { criteria },
    place: { placeId: "p", name: "Spa Hoa Mai", category: "Spa" },
    website: { url: "https://a.vn", reachable: true, https: true, hasViewport: true, hasPhone: true, hasBooking: false, hasMenu: false, hasPrices: false, hasSchema: false, social: {}, wordCount: 100, mobileScore: 60, seo, checkedAt: 1 },
    brandSignals: brand,
    createdAt: 1,
    updatedAt: 1,
  };
}

describe("chấm tiêu chí Team X tự động", () => {
  it("website, báo, entity, đối thủ, ngành local tự chấm; sales chỉ nhập DR, traffic, backlink", () => {
    const r = new Map(evaluateCriteria(xCriteria, xClient()).map((x) => [x.code, x]));
    expect(r.get("WEB-POSTS")).toMatchObject({ level: "Yếu", value: "12 bài", source: "Thu thập" });
    expect(r.get("WEB-BLOG")?.level).toBe("Mạnh");
    expect(r.get("WEB-HEADING")).toMatchObject({ level: "Yếu", value: "1/6 trang lỗi heading" });
    expect(r.get("WEB-CTA")?.level).toBe("Mạnh");
    expect(r.get("WEB-IMG")?.level).toBe("Mạnh");
    expect(r.get("WEB-DMCA")?.level).toBe("Yếu");
    expect(r.get("ENTITY")?.level).toBe("Yếu");
    expect(r.get("PRESS-BIG")?.level).toBe("Yếu");
    expect(r.get("PRESS-LOCAL")?.level).toBe("Yếu");
    expect(r.get("BUDGET-SIGN")?.category).toBe("Chưa rõ");
    expect(r.get("COMP-PRESS")?.category).toBe("Có");
    expect(r.get("LOCAL-NEED")?.category).toBe("Có");
    expect(r.get("SEO-DR")?.level).toBe("Không rõ");
    expect(r.get("SEO-BL-RATIO")?.level).toBe("Không rõ");

    const typed = new Map(evaluateCriteria(xCriteria, xClient({ "SEO-DR": "5", "SEO-TRAFFIC": "500", "SEO-BACKLINK": "2000", "PRESS-BIG": "4" })).map((x) => [x.code, x]));
    expect(typed.get("SEO-BL-RATIO")).toMatchObject({ level: "Yếu", value: "4 backlink / 1 traffic" });
    expect(typed.get("BUDGET-SIGN")?.category).toBe("Có ngân sách");
  });

  it("chỉ cần nhập DR và traffic là nhận diện được X1; điều kiện số dùng số tự đo (PRESS-BIG 0 - 3)", () => {
    const c = xClient({ "SEO-DR": "5", "SEO-TRAFFIC": "300" });
    const s = suggestCase(xCases, evaluateCriteria(xCriteria, c), c);
    expect(s.candidates.find((x) => x.code === "X3")?.matched).toContain("PRESS-BIG 0 - 3");
    expect(s.pick).toBe("X1");
  });
});
