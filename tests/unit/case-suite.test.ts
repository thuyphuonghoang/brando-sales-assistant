// Bộ test nhận diện case: điều kiện chép nguyên văn từ tab Case của Bộ chuẩn (06/12/2026),
// mỗi case một khách mẫu dựng theo đúng mô tả trong bản phỏng vấn leader. Sửa tab Case thì cập nhật file này.
import { describe, expect, it } from "vitest";
import { parseCases, parseCriteria } from "@/lib/sheets-parse";
import { evaluateCriteria, suggestCase } from "@/lib/standard";
import type { Client, MapsExtra, PlaceInfo, WebsiteAudit } from "@/lib/types";

const criteria = parseCriteria([
  ["Mã", "Kênh", "Chỉ số", "Cách lấy dữ liệu tự động", "Yếu", "Trung bình", "Mạnh", "Ghi chú"],
  ["MAP-REV", "Google Maps", "Số review", "", "< 100", "100 - 500 (trung bình); 500 - 1.000 (trung bình cao)", "> 1.000", ""],
  ["MAP-POST", "Google Maps", "Bài viết chủ sở hữu", "", "< 1 bài/tháng", "Khoảng 1 bài/3 tuần (ổn)", "Đăng hàng ngày", ""],
  ["MAP-RATING", "Google Maps", "Điểm sao", "", "< 4.0", "4.0 - 4.5", "> 4.5", ""],
  ["MAP-COMPETE", "Google Maps", "Mức cạnh tranh", "", "", "", "", "Phân loại: cạnh tranh cao, cạnh tranh trung bình, cạnh tranh thấp"],
  ["TRIP-VERIFIED", "Tripadvisor", "Hồ sơ đã xác minh", "", "Chưa tạo / chưa xác minh", "", "Đã xác minh", ""],
  ["FB-STATUS", "Facebook", "Tình trạng Fanpage", "", "Bỏ trống / mới tạo", "Chăm cơ bản", "Chăm đều", ""],
  ["WEB-EXIST", "Website", "Có website", "", "Chưa có", "", "Có", ""],
  ["OTA-REV", "OTA", "Số review Booking / Agoda", "", "< 10", "10 - 50", "> 50", ""],
  ["AREA", "Khu vực", "Khu vực", "", "", "", "", "Phân loại: khu phố Tây, thành phố du lịch, khu dân cư local"],
]);

const cases = parseCases([
  ["Mã case", "Ngành tham chiếu", "Điều kiện nhận diện (theo tab Tiêu chí)", "Nhóm dịch vụ", "Mục tiêu tư vấn"],
  ["A1", "Ngành cạnh tranh ở khu phố Tây (nhà hàng, bar, cafe...)", "AREA = khu phố Tây; MAP-COMPETE = cạnh tranh cao; MAP-REV < 100; MAP-POST = Yếu (không đăng); điểm sao khoảng 4.0; TRIP-VERIFIED = chưa tạo", "Nhận biết", ""],
  ["A2", "Nhà hàng ở thành phố du lịch", "AREA = thành phố du lịch; MAP-COMPETE = cạnh tranh cao; MAP-REV 100 - 500; MAP-POST rải rác; điểm sao 3.7 - 4.5; TRIP-VERIFIED = chưa tạo", "Chuyển đổi", ""],
  ["A3", "Spa ở thành phố du lịch", "Như A2, ngành dịch vụ làm đẹp / chăm sóc", "Chuyển đổi", ""],
  ["A4", "Cafe, quán ăn local (cạnh tranh trung bình)", "MAP-COMPETE = cạnh tranh trung bình; MAP-REV 50 - 100; điểm sao 3.7 - 4.5; MAP-POST = Yếu (chưa đăng); FB-STATUS = Yếu (bỏ trống / mới tạo)", "Chuyển đổi", ""],
  ["A5", "Nha khoa, B2B và ngành dịch vụ chuyên môn", "MAP-REV 50 - 200; điểm sao 3.7 - 4.5; MAP-POST = Yếu (chưa đăng); FB-STATUS = Trung bình (chăm cơ bản); WEB-EXIST = Mạnh (có website cơ bản)", "Chuyển đổi", ""],
  ["A6", "Homestay, lưu trú, khách sạn", "MAP-REV 30 - 200; điểm sao 3.7 - 4.5; MAP-POST không đều; chỉ có OTA cơ bản; OTA-REV 5 - 10; TRIP-VERIFIED = chưa có", "Nhận biết", ""],
]);

const DAY = 86_400_000;
const site = (ok: boolean): WebsiteAudit => ({ url: "https://x.vn", reachable: ok, https: true, hasViewport: true, hasPhone: true, hasBooking: false, hasMenu: false, hasPrices: false, hasSchema: false, social: {}, wordCount: 300, mobileScore: null, checkedAt: 0 });
const extra = (posts30: number): MapsExtra => ({ postsLast30: posts30, postsTotal: posts30, checkedAt: Date.now() - DAY });
const comps = (n: number) => [n, n, n].map((r, i) => ({ placeId: `c${i}`, name: "đối thủ", reviewCount: r }));

function client(o: { industry: string; place: Partial<PlaceInfo>; posts30?: number; typed?: Record<string, string>; website?: WebsiteAudit | null; competitors?: number }): Client {
  return {
    id: "c",
    name: "Khách mẫu",
    industry: o.industry,
    inputs: {},
    ownerId: "u",
    ownerName: "U",
    collaboratorIds: [],
    teamId: "t",
    status: "research",
    sections: { company_info: {}, online_presence: {}, competitors: {}, industry_notes: {}, meeting_notes: {} },
    business: { criteria: o.typed ?? {} },
    place: { placeId: "p", name: "Khách mẫu", ...o.place },
    competitors: o.competitors != null ? comps(o.competitors) : [],
    mapsExtra: o.posts30 != null ? extra(o.posts30) : null,
    website: o.website ?? null,
    createdAt: 0,
    updatedAt: 0,
  } as Client;
}

const pick = (c: Client) => suggestCase(cases, evaluateCriteria(criteria, c), c);

describe("Bộ test 6 case theo bản phỏng vấn leader", () => {
  it("Case 1: quán phố Tây, < 100 review, không đăng bài, ~4.0 sao, chưa có Trip → A1", () => {
    const c = client({ industry: "F&B (nhà hàng, cafe, bar, quán ăn)", place: { address: "120 Bùi Viện, Quận 1, Hồ Chí Minh", reviewCount: 70, rating: 4.0 }, posts30: 0, typed: { "TRIP-VERIFIED": "Yếu" }, competitors: 800 });
    expect(pick(c).pick).toBe("A1");
  });
  it("Case 2: nhà hàng Hội An, 100–500 review, đăng rải rác, 4.2 sao, chưa có Trip → A2", () => {
    const c = client({ industry: "F&B (nhà hàng, cafe, bar, quán ăn)", place: { address: "10 Trần Phú, Hội An, Quảng Nam", reviewCount: 300, rating: 4.2 }, posts30: 1, typed: { "TRIP-VERIFIED": "Yếu" }, competitors: 600 });
    expect(pick(c).pick).toBe("A2");
  });
  it("Case 3 có cùng điều kiện với Case 2: spa Hội An → app báo hoà A2/A3 hoặc chọn nhờ ngành, không chọn case khác", () => {
    const c = client({ industry: "Spa, làm đẹp", place: { address: "10 Trần Phú, Hội An, Quảng Nam", reviewCount: 300, rating: 4.2 }, posts30: 1, typed: { "TRIP-VERIFIED": "Yếu" }, competitors: 600 });
    const s = pick(c);
    expect(s.candidates.slice(0, 2).map((x) => x.code).sort()).toEqual(["A2", "A3"]);
    expect(s.pick === null || s.pick === "A3").toBe(true);
  });
  it("Case 4: quán local 80 review, chưa đăng Map, Fanpage bỏ trống, cạnh tranh trung bình → A4", () => {
    const c = client({ industry: "F&B (nhà hàng, cafe, bar, quán ăn)", place: { address: "5 Lê Lợi, Thủ Dầu Một, Bình Dương", reviewCount: 80, rating: 4.1 }, posts30: 0, typed: { "FB-STATUS": "Yếu" }, competitors: 200 });
    expect(pick(c).pick).toBe("A4");
  });
  it("Case 5: nha khoa 120 review, 4.2 sao, chưa đăng Map, Fanpage chăm cơ bản, có website cơ bản → A5", () => {
    const c = client({ industry: "Nha khoa, phòng khám", place: { address: "1 Nguyễn Trãi, Thanh Xuân, Hà Nội", reviewCount: 120, rating: 4.2 }, posts30: 0, typed: { "FB-STATUS": "Trung bình" }, website: site(true) });
    const s = pick(c);
    expect(s.pick).toBe("A5");
    expect(s.candidates.find((x) => x.code === "A5")!.matched).toHaveLength(5);
  });
  it("Case 6: homestay 80 review, 4.3 sao, đăng không đều, Booking 8 review, chưa có Trip → A6", () => {
    const c = client({ industry: "Lưu trú (homestay, khách sạn)", place: { address: "3 Phan Đình Phùng, Đà Lạt, Lâm Đồng", reviewCount: 80, rating: 4.3 }, posts30: 1, typed: { "OTA-REV": "8", "TRIP-VERIFIED": "Yếu" } });
    const s = pick(c);
    expect(s.pick).toBe("A6");
    expect(s.candidates.find((x) => x.code === "A6")!.unchecked).toEqual(["chỉ có OTA cơ bản"]);
  });
  it("Case 5 nhưng sales chưa nhập Fanpage / chưa khám website → không tự chọn bừa", () => {
    const c = client({ industry: "Nha khoa, phòng khám", place: { reviewCount: 120, rating: 4.2 } });
    const s = pick(c);
    expect(s.candidates.find((x) => x.code === "A5")!.unchecked.length).toBeGreaterThanOrEqual(2);
  });
});
