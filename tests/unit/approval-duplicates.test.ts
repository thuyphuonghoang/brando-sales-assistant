import { describe, expect, it } from "vitest";
import { canLeadReview } from "@/lib/approval";
import { findDuplicate, nameKey } from "@/lib/duplicates";

describe("trưởng nhóm duyệt tài khoản", () => {
  const lead = { role: "lead" as const, serviceTeam: "x" as const };
  const pending = { role: "sales" as const, active: true, approved: false };

  it("duyệt được tài khoản chờ duyệt cùng team hoặc chưa chọn team", () => {
    expect(canLeadReview(lead, { ...pending, serviceTeam: "x" })).toBe(true);
    expect(canLeadReview(lead, pending)).toBe(true);
  });
  it("không duyệt tài khoản team khác, đã duyệt, đã khoá hoặc admin", () => {
    expect(canLeadReview(lead, { ...pending, serviceTeam: "agency" })).toBe(false);
    expect(canLeadReview(lead, { ...pending, approved: true })).toBe(false);
    expect(canLeadReview(lead, { ...pending, approved: undefined })).toBe(false);
    expect(canLeadReview(lead, { ...pending, active: false })).toBe(false);
    expect(canLeadReview(lead, { ...pending, role: "admin" })).toBe(false);
  });
  it("sales không duyệt được, admin duyệt được tất cả", () => {
    expect(canLeadReview({ role: "sales" }, pending)).toBe(false);
    expect(canLeadReview({ role: "admin" }, { ...pending, serviceTeam: "agency" })).toBe(true);
  });
});

describe("chặn hồ sơ trùng", () => {
  const old = { name: "Nhà hàng Đông Phương", inputs: { mapsUrl: "https://maps.app.goo.gl/abc" }, ownerName: "Sales Một", createdAt: 0 };

  it("chuẩn hoá tên: bỏ dấu, hoa thường, ký tự thừa", () => {
    expect(nameKey("  NHÀ HÀNG  Đông-Phương ")).toBe("nha hang dong phuong");
  });
  it("trùng tên dù khác dấu và hoa thường", () => {
    expect(findDuplicate({ name: "nha hang dong phuong" }, [old])?.reason).toBe("trùng tên doanh nghiệp");
  });
  it("trùng link Google Maps dù khác tên", () => {
    expect(findDuplicate({ name: "Đông Phương Q1", mapsUrl: "https://maps.app.goo.gl/abc" }, [old])?.reason).toBe("trùng link Google Maps");
  });
  it("khác tên và khác link thì không trùng", () => {
    expect(findDuplicate({ name: "Cà phê Sáng", mapsUrl: "https://maps.app.goo.gl/xyz" }, [old])).toBeNull();
  });
});
