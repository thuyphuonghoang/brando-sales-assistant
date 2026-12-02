import { describe, expect, it } from "vitest";
import { buildMapsPrompt, parseMapsAnswer } from "@/lib/maps-gemini";

describe("đọc Google Maps qua Gemini", () => {
  it("câu lệnh có tên khách và tên trên Maps", () => {
    const p = buildMapsPrompt({ name: "Biển Xanh", mapsName: "Nhà hàng Biển Xanh" });
    expect(p).toContain("Biển Xanh");
    expect(p).toContain("Nhà hàng Biển Xanh");
    expect(p).toContain("Never guess numbers");
  });

  it("chuẩn hoá JSON (kể cả bọc ```json), gắn place_id từ nguồn Maps", () => {
    const text = '```json\n{"business":{"name":"Nhà hàng Biển Xanh","address":"12 Võ Nguyên Giáp, Đà Nẵng","rating":4.4,"reviewCount":"1.234","phone":"0905 123 456","website":null,"services":["Dine-in","Reservations"],"reviews":[{"rating":5,"text":"Hải sản tươi"}]},"competitors":[{"name":"Hải sản Bé Mặn","rating":4.5,"reviewCount":8000},{"name":"Nhà hàng Biển Xanh"},{"rating":4}]}\n```';
    const r = parseMapsAnswer(text, [{ maps: { title: "Nhà hàng Biển Xanh", placeId: "places/ChIJabc", uri: "https://maps.google.com/?cid=1" } }]);
    expect(r.place).toMatchObject({
      placeId: "ChIJabc",
      name: "Nhà hàng Biển Xanh",
      rating: 4.4,
      reviewCount: 1234,
      website: undefined,
      source: "gemini-maps",
      googleMapsUri: "https://maps.google.com/?cid=1",
    });
    expect(r.place?.actionButtons).toEqual(["Gọi", "Đặt chỗ"]);
    expect(r.place?.photoCount).toBeUndefined();
    expect(r.competitors.map((c) => c.name)).toEqual(["Hải sản Bé Mặn"]);
  });

  it("số vô lý hoặc câu trả lời hỏng → bỏ qua, không lỗi", () => {
    expect(parseMapsAnswer('{"business":{"name":"X","rating":9}}').place?.rating).toBeUndefined();
    expect(parseMapsAnswer("Xin lỗi, không tìm thấy")).toEqual({ place: null, competitors: [] });
    expect(parseMapsAnswer('{"business":null,"competitors":[]}')).toEqual({ place: null, competitors: [] });
  });
});
