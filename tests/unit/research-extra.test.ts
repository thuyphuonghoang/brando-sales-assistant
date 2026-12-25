import { describe, expect, it } from "vitest";
import { detectLang, langStats, matchAreaOption, suggestArea } from "@/lib/area";
import { hintFor, parseOtaSnippet, titleMatches } from "@/lib/ota-hints";
import { firstPlace, lowShare, parseOutscraperPlace, replyShare } from "@/lib/outscraper";
import { readPhotoGroups, missingGroups } from "@/lib/photo-audit";
import { defaultIndustries, parseCriteria, parseScored, parseWeight } from "@/lib/sheets-parse";
import { competitorMedian, evaluateCriteria, suggestCase } from "@/lib/standard";
import type { Client } from "@/lib/types";

const criteria = parseCriteria([
  ["Mã", "Kênh", "Chỉ số", "Cách lấy dữ liệu tự động", "Yếu", "Trung bình", "Mạnh", "Ghi chú", "Nguồn", "Tính điểm", "Trọng số"],
  ["MAP-REV", "Google Maps", "Số review", "Places", "< 100", "100 - 500", "> 1.000", "", "", "", "3"],
  ["MAP-RATING", "Google Maps", "Điểm sao", "Places", "< 4.0", "4.0 - 4.5", "> 4.5", "", "", "", ""],
  ["MAP-VERIFIED", "Google Maps", "Xác minh", "Outscraper", "Chưa xác minh", "", "Đã xác minh", "", "", "", ""],
  ["MAP-LOW", "Google Maps", "Tỷ lệ review 1-3 sao", "Outscraper", "> 20%", "10 - 20%", "< 10%", "", "", "", ""],
  ["MAP-REPLY", "Google Maps", "Review có phản hồi", "Outscraper", "", "", "", "", "", "", ""],
  ["MAP-POST", "Google Maps", "Bài viết chủ sở hữu", "Outscraper", "< 1 bài/tháng", "Khoảng 1 bài/3 tuần (ổn)", "Đăng hàng ngày", "", "", "", ""],
  ["MAP-PHOTO", "Google Maps", "Độ đa dạng hình ảnh", "Gemini", "Thiếu nhóm ảnh", "", "Đủ", "", "", "", ""],
  ["MAP-LANG", "Google Maps", "Ngôn ngữ review", "", "", "", "", "", "", "Không", ""],
  ["TRIP-REV", "Tripadvisor", "Số review", "", "< 30", "30 - 100", "> 100", "", "", "", ""],
  ["AREA", "Khu vực", "Khu vực kinh doanh", "", "", "", "", "Phân loại: khu phố Tây, thành phố du lịch, khu dân cư local", "", "Không", ""],
  ["WEB-EXIST", "Website", "Có website", "", "Chưa có", "", "Có", "", "", "", ""],
]);

function client(over: Partial<Client>): Client {
  return {
    id: "c1",
    name: "Quán Ngon Bùi Viện",
    industry: "F&B",
    inputs: {},
    ownerId: "u",
    ownerName: "U",
    collaboratorIds: [],
    teamId: "t",
    status: "research",
    sections: { company_info: {}, online_presence: {}, competitors: {}, industry_notes: {}, meeting_notes: {} },
    business: {},
    createdAt: 0,
    updatedAt: 0,
    ...over,
  } as Client;
}

describe("cột Tính điểm / Trọng số", () => {
  it("đọc cột, dòng không tính điểm không vào bảng chấm", () => {
    expect(parseScored("Không")).toBe(false);
    expect(parseScored("")).toBe(true);
    expect(parseWeight("0,5")).toBe(0.5);
    expect(parseWeight("abc")).toBe(1);
    const list = defaultIndustries(criteria)[0].checklist;
    expect(list.find((i) => i.item_code === "AREA")).toBeUndefined();
    expect(list.find((i) => i.item_code === "MAP-REV")!.weight).toBe(3);
  });
});

describe("Outscraper", () => {
  const raw = {
    status: "Success",
    data: [
      {
        verified: false,
        reviews_per_score: { "1": 10, "2": 5, "3": 5, "4": 30, "5": 50 },
        posts: [{ timestamp: 1_700_000_000 }, { timestamp: 1_700_000_000 - 40 * 86400 }],
        photos_count: 42,
        menu_link: "https://example.com/menu",
        reservation_links: ["https://booking.example.com/x"],
        reviews_data: [
          { review_rating: 5, review_text: "Great!", owner_answer: "Thanks" },
          { review_rating: 4, review_text: "Ngon lắm", owner_answer: null },
        ],
      },
    ],
  };
  it("chuẩn hoá trường", () => {
    const p = firstPlace(raw)!;
    const x = parseOutscraperPlace(p, 1_700_000_000_000 + 86_400_000);
    expect(x.verified).toBe(false);
    expect(x.postsLast30).toBe(1);
    expect(x.postsTotal).toBe(2);
    expect(x.bookingLinks).toEqual(["https://booking.example.com/x"]);
    expect(lowShare(x)!.share).toBeCloseTo(0.2);
    expect(replyShare(x)).toEqual({ share: 0.5, replied: 1, total: 2 });
  });
  it("chấm MAP-VERIFIED, MAP-LOW theo ngưỡng %, MAP-REPLY chỉ ghi giá trị khi sheet chưa có ngưỡng", () => {
    const x = parseOutscraperPlace(firstPlace(raw)!, 1_700_000_000_000);
    const r = evaluateCriteria(criteria, client({ mapsExtra: x }));
    const by = (c: string) => r.find((y) => y.code === c)!;
    expect(by("MAP-VERIFIED").level).toBe("Yếu");
    expect(by("MAP-LOW").level).toBe("Trung bình");
    expect(by("MAP-REPLY").level).toBe("Không rõ");
    expect(by("MAP-REPLY").value).toContain("50%");
    expect(by("MAP-POST").level).toBe("Trung bình");
  });
});

describe("Ngôn ngữ, khu vực, đối thủ, điểm sao, website", () => {
  it("đoán ngôn ngữ theo bộ chữ", () => {
    expect(detectLang("Món ăn ngon")).toBe("Tiếng Việt");
    expect(detectLang("맛있어요")).toBe("Tiếng Hàn");
    expect(detectLang("Very good food")).toBe("Tiếng Anh/Âu");
    expect(langStats(["Ngon", "Good food", "おいしい", "👍"]).foreign).toBe(2);
  });
  it("gợi ý khu vực", () => {
    expect(suggestArea("188 Bùi Viện, Phạm Ngũ Lão, Quận 1, Hồ Chí Minh", null)!.kind).toBe("pho-tay");
    expect(suggestArea("12 Trần Phú, Hội An, Quảng Nam", 0.1)!.kind).toBe("du-lich");
    expect(suggestArea("5 Lê Lợi, Thủ Dầu Một, Bình Dương", 0)!.kind).toBe("dan-cu");
    expect(matchAreaOption("du-lich", ["khu phố Tây", "thành phố du lịch", "khu dân cư local"])).toBe("thành phố du lịch");
  });
  it("AREA gợi ý dùng được cho nhận diện case, sales chọn thì thắng", () => {
    const c = client({ place: { placeId: "p", name: "Quán", address: "188 Bùi Viện, Quận 1", rating: 4.6, reviewCount: 80 } });
    const r = evaluateCriteria(criteria, c);
    const area = r.find((x) => x.code === "AREA")!;
    expect(area.category).toBe("khu phố Tây");
    expect(area.scored).toBe(false);
    const s = suggestCase([{ code: "A1", name: "Phố Tây", signals: "AREA = khu phố Tây; MAP-REV < 100" } as never], r, c);
    expect(s.candidates[0].matched).toHaveLength(2);
    expect(r.find((x) => x.code === "MAP-RATING")!.level).toBe("Mạnh");
  });
  it("trung vị review đối thủ và WEB-EXIST", () => {
    const c = client({
      place: { placeId: "p", name: "Quán", reviewCount: 80 },
      competitors: [{ reviewCount: 100 }, { reviewCount: 300 }, { reviewCount: 900 }].map((x, i) => ({ placeId: `c${i}`, name: "x", ...x })),
    });
    expect(competitorMedian(c)).toEqual({ median: 300, n: 3 });
    const r = evaluateCriteria(criteria, c);
    expect(r.find((x) => x.code === "MAP-REV")!.evidence).toContain("trung vị 300");
    expect(r.find((x) => x.code === "WEB-EXIST")!.level).toBe("Yếu");
  });
  it("MAP-PHOTO từ phân loại ảnh", () => {
    const a = readPhotoGroups({ photos: [{ group: "sản phẩm" }, { group: "không gian" }, { group: "khác" }] }, 3);
    expect(missingGroups(a)).toEqual(["nhân viên", "khách hàng"]);
    const r = evaluateCriteria(criteria, client({ photoAudit: a }));
    expect(r.find((x) => x.code === "MAP-PHOTO")!.level).toBe("Yếu");
  });
});

describe("Gợi ý Tripadvisor / OTA", () => {
  it("đọc thứ hạng, số review từ đoạn trích", () => {
    expect(parseOtaSnippet("Xếp hạng #12 trên 345 nhà hàng ở Hội An · 1.234 đánh giá")).toEqual({ rank: 12, rankOf: 345, reviews: 1234 });
    expect(parseOtaSnippet("#3 of 120 Restaurants in Hoi An. 56 reviews")).toEqual({ rank: 3, rankOf: 120, reviews: 56 });
  });
  it("chỉ nhận kết quả đúng trang và đúng tên", () => {
    expect(titleMatches("QUÁN NGON BÙI VIỆN, Ho Chi Minh City - Tripadvisor", "Quán Ngon Bùi Viện")).toBe(true);
    expect(titleMatches("Nhà hàng khác - Tripadvisor", "Quán Ngon Bùi Viện")).toBe(false);
    // Tripadvisor bỏ chữ "Nhà hàng"; khớp qua tên riêng hoặc đường dẫn.
    expect(titleMatches("PHO THIN, Hanoi - Restaurant Reviews - Tripadvisor", "Nhà hàng Phở Thìn")).toBe(true);
    expect(titleMatches("Restaurant Reviews - Tripadvisor", "Nhà hàng Phở Thìn", "https://www.tripadvisor.com/Restaurant_Review-g293924-d1-Reviews-Pho_Thin-Hanoi.html")).toBe(true);
    expect(titleMatches("Phở Lý Quốc Sư - Tripadvisor", "Nhà hàng Phở Thìn")).toBe(false);
    expect(hintFor("tripadvisor", [{ title: "PHO THIN, Hanoi - Tripadvisor", link: "https://www.tripadvisor.com/x" }], { names: ["Phở Thìn", "Phở Thìn Lò Đúc"] }).found).toBe(true);
    const h = hintFor("tripadvisor", [{ title: "Quán Ngon Bùi Viện - Tripadvisor", link: "https://www.tripadvisor.com.vn/Restaurant_Review-x", snippet: "#12 trên 345 · 80 đánh giá" }], { names: ["Quán Ngon Bùi Viện"] });
    expect(h).toMatchObject({ found: true, rank: 12, reviews: 80 });
    const r = evaluateCriteria(criteria, client({ otaHints: { tripadvisor: h, checkedAt: 0 } }));
    const trip = r.find((x) => x.code === "TRIP-REV")!;
    expect(trip.level).toBe("Không rõ");
    expect(trip.hint).toContain("80 review");
  });
});

describe("Đếm lượt miễn phí", async () => {
  const { forecast, monthKey, canSpendFree, usageMessage, PAID_SERVICES } = await import("@/lib/usage");
  // 10/12/2026 12:00 giờ VN
  const now = Date.UTC(2026, 11, 10, 5);
  it("tháng theo giờ VN", () => {
    expect(monthKey(Date.UTC(2026, 10, 30, 18))).toBe("2026-12");
  });
  it("dùng chậm, không hết trước đầu tháng → ổn", () => {
    expect(forecast(100, 500, now).level).toBe("ok");
  });
  it("dùng nhanh → cảnh báo 7 ngày rồi 3 ngày, hết lượt thì dừng", () => {
    // ~9,5 ngày đã qua; 300 lượt → ~31/ngày → còn 200 ≈ 6,3 ngày
    expect(forecast(300, 500, now).level).toBe("warn7");
    expect(forecast(420, 500, now).level).toBe("warn3");
    expect(forecast(500, 500, now).level).toBe("exhausted");
    expect(canSpendFree(490, 20, 500)).toBe(false);
    expect(usageMessage(PAID_SERVICES[0], forecast(420, 500, now))).toContain("khoảng 1 ngày");
  });
});

describe("Câu gợi ý cho sales", async () => {
  const { askText, missingBusinessQuestions } = await import("@/lib/questions");
  it("chỉ số có câu gợi ý riêng, chỉ số khác dùng cột Cách lấy dữ liệu", () => {
    expect(askText("FB-ADS")).toContain("Thư viện quảng cáo");
    expect(askText("XYZ", "Đếm tay")).toBe("Kiểm tra: Đếm tay");
  });
  it("nhắc hỏi thông tin kinh doanh còn thiếu", () => {
    expect(missingBusinessQuestions({ business: { goals: "Tăng khách", budget: 10_000_000 } }).map((q) => q.field)).toEqual(["decisionMaker", "timeline"]);
  });
});

describe("Điều kiện case ghi thẳng mức, gợi ý mức cạnh tranh", () => {
  const crit2 = parseCriteria([
    ["Mã", "Kênh", "Chỉ số", "Cách lấy dữ liệu tự động", "Yếu", "Trung bình", "Mạnh", "Ghi chú"],
    ["FB-STATUS", "Facebook", "Tình trạng Fanpage", "", "Bỏ trống / mới tạo", "Chăm cơ bản", "Chăm đều", ""],
    ["MAP-COMPETE", "Google Maps", "Mức cạnh tranh", "", "", "", "", "Phân loại: cạnh tranh cao, cạnh tranh trung bình, cạnh tranh thấp"],
  ]);
  it("FB-STATUS = Trung bình chỉ khớp đúng mức", () => {
    const c = client({ business: { criteria: { "FB-STATUS": "Trung bình" } } });
    const r = evaluateCriteria(crit2, c);
    const cases = [
      { code: "A4", name: "", signals: "FB-STATUS = Yếu (bỏ trống / mới tạo)", group: "", goal: "" },
      { code: "A5", name: "", signals: "FB-STATUS = Trung bình", group: "", goal: "" },
    ];
    const s = suggestCase(cases, r, c);
    expect(s.candidates.find((x) => x.code === "A5")!.matched).toHaveLength(1);
    expect(s.candidates.find((x) => x.code === "A4")!.failed).toHaveLength(1);
  });
  it("gợi ý mức cạnh tranh theo đối thủ", () => {
    const c = client({ competitors: [600, 800, 900].map((n, i) => ({ placeId: `c${i}`, name: "x", reviewCount: n })) });
    expect(evaluateCriteria(crit2, c).find((x) => x.code === "MAP-COMPETE")!.category).toBe("cạnh tranh cao");
  });
});
