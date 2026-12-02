import { describe, expect, it } from "vitest";
import { distanceMeters, isGoogleHost, isShortMapsUrl, parseMapsUrl } from "@/lib/maps-url";

describe("đọc link Google Maps", () => {
  it("lấy tên và toạ độ ghim (!3d!4d) thay vì tâm bản đồ (@)", () => {
    const r = parseMapsUrl(
      "https://www.google.com/maps/place/Nh%C3%A0+h%C3%A0ng+Bi%E1%BB%83n+Xanh/@16.06,108.24,17z/data=!3m1!4b1!4m6!3m5!1s0x0:0x1!8m2!3d16.0612!4d108.2456",
    );
    expect(r).toEqual({ name: "Nhà hàng Biển Xanh", lat: 16.0612, lng: 108.2456 });
  });

  it("đọc place_id và ?q=", () => {
    expect(parseMapsUrl("https://www.google.com/maps/search/?api=1&query=Biển+Xanh&query_place_id=ChIJabc-123").placeId).toBe("ChIJabc-123");
    expect(parseMapsUrl("https://maps.google.com/?q=Phở Thìn Hà Nội").name).toBe("Phở Thìn Hà Nội");
    expect(parseMapsUrl("https://maps.google.com/?q=21.02,105.85")).toEqual({ lat: 21.02, lng: 105.85 });
  });

  it("link rác hoặc rỗng không làm lỗi", () => {
    expect(parseMapsUrl("abc")).toEqual({});
    expect(parseMapsUrl(undefined)).toEqual({});
  });

  it("nhận link rút gọn, chỉ đi theo tên miền Google", () => {
    expect(isShortMapsUrl("https://maps.app.goo.gl/AbCd")).toBe(true);
    expect(isShortMapsUrl("https://www.google.com/maps/place/x")).toBe(false);
    expect(isGoogleHost("https://www.google.com.vn/maps/place/x")).toBe(true);
    expect(isGoogleHost("https://evil.example.com/google.com")).toBe(false);
  });

  it("tính khoảng cách", () => {
    expect(Math.round(distanceMeters({ lat: 16, lng: 108 }, { lat: 16.001, lng: 108 }))).toBe(111);
  });
});
