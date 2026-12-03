import { describe, expect, it } from "vitest";
import { buildSummaryPrompt, collectOrganic, pickPlace, serperPlaceToInfo } from "@/lib/serper";

describe("Serper.dev", () => {
  const places = [
    { title: "Đồng Phục Gilio Hà Nội", latitude: 21.03, longitude: 105.85, cid: "1" },
    { title: "Cửa hàng ABC", latitude: 16.0612, longitude: 108.2456, cid: "2" },
    { title: "Đồng phục Đà Nẵng - Gilio Uniform", latitude: 16.0613, longitude: 108.2457, cid: "3", rating: 4.8, ratingCount: 120 },
  ];

  it("có ghim: chọn kết quả gần ghim và giống tên nhất", () => {
    expect(pickPlace(places, "Đồng phục Đà Nẵng - Gilio Uniform", { lat: 16.0612, lng: 108.2456 })?.cid).toBe("3");
  });

  it("không ghim: chọn kết quả giống tên nhất", () => {
    expect(pickPlace(places, "Gilio Uniform Đà Nẵng")?.cid).toBe("3");
    expect(pickPlace([], "x")).toBeNull();
  });

  it("chuyển kết quả Maps + đánh giá thành PlaceInfo", () => {
    const p = serperPlaceToInfo(
      { ...places[2], type: "Cửa hàng đồng phục", phoneNumber: "0905 000 000", website: "https://gilio.vn", openingHours: { "Thứ Hai": "8:00–17:30" } },
      [{ rating: 5, snippet: "May đẹp", date: "1 tuần trước", user: { name: "An" } }, { rating: 4 }],
    );
    expect(p).toMatchObject({
      name: "Đồng phục Đà Nẵng - Gilio Uniform",
      category: "Cửa hàng đồng phục",
      rating: 4.8,
      reviewCount: 120,
      hours: ["Thứ Hai: 8:00–17:30"],
      actionButtons: ["Gọi", "Website"],
      location: { lat: 16.0613, lng: 108.2457 },
      source: "serper",
      googleMapsUri: "https://maps.google.com/?cid=3",
    });
    expect(p?.recentReviews).toEqual([{ author: "An", rating: 5, text: "May đẹp", time: "1 tuần trước" }]);
    expect(p?.photoCount).toBeUndefined();
  });

  it("gom kết quả tìm kiếm, bỏ trùng link, đánh số nguồn", () => {
    const r = collectOrganic([
      [{ title: "Gilio", link: "https://www.gilio.vn/", snippet: "May đồng phục" }],
      [{ title: "Gilio", link: "https://www.gilio.vn/" }, { title: "FB", link: "https://facebook.com/gilio" }, { title: "no link" }],
    ]);
    expect(r.sources).toEqual([
      { title: "Gilio (gilio.vn)", url: "https://www.gilio.vn/" },
      { title: "FB (facebook.com)", url: "https://facebook.com/gilio" },
    ]);
    expect(r.snippets[1]).toContain("[2]");
    expect(buildSummaryPrompt({ name: "Gilio", industry: "Khác" }, r.snippets)).toContain("[1] Gilio");
  });
});
