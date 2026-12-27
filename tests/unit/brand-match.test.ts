import { describe, expect, it } from "vitest";
import { coreName, matchBrand, parseAddress, searchName, type BrandIdentity } from "@/lib/brand-match";
import { classifyPress, type BrandSignals } from "@/lib/brand-signals";
import { describeHint, hintFor } from "@/lib/ota-hints";
import { ownDomain } from "@/lib/seo-metrics";
import { parseCriteria } from "@/lib/sheets-parse";
import { evaluateCriteria } from "@/lib/standard";
import type { Client } from "@/lib/types";

const loDuc: BrandIdentity = {
  names: ["Phở Thìn 13 Lò Đúc", "Phở Thìn"],
  address: "13 P. Lò Đúc, Ngô Thì Nhậm, Hai Bà Trưng, Hà Nội 100000, Việt Nam",
  phone: "024 3821 2709",
  website: "https://phothin13loduc.vn",
};
const maMay: BrandIdentity = { names: ["La Siesta Classic Ma May"], address: "94 P. Mã Mây, Hàng Buồm, Hoàn Kiếm, Hà Nội, Việt Nam" };
const hangBe: BrandIdentity = { names: ["La Siesta Premium Hang Be"], address: "27 P. Hàng Bè, Hoàn Kiếm, Hà Nội, Việt Nam" };

describe("đọc địa chỉ và tên", () => {
  it.each([
    ["13 P. Lò Đúc, Hai Bà Trưng, Hà Nội 100000, Việt Nam", "13", "lo-duc"],
    ["Tầng 2, 123/4B Nguyễn Trãi, Quận 1, Hồ Chí Minh", "123-4b", "nguyen-trai"],
    ["Số 5 Đường Lê Lợi, Huế", "5", "le-loi"],
    ["94 Ma May Street, Hanoi", "94", "ma-may"],
    ["", "", ""],
  ])("%s", (a, number, street) => {
    expect(parseAddress(a)).toMatchObject({ number, street });
  });
  it("tên rút gọn bỏ loại hình và địa chỉ", () => {
    expect(coreName("Nhà hàng Phở Thìn 13 Lò Đúc", loDuc.address)).toBe("pho-thin");
    expect(coreName("Spa Hoa")).toBe("spa-hoa");
    expect(searchName(loDuc)).toBe("Phở Thìn");
    expect(searchName({ names: ["Spa Hoa Mai"] })).toBe("Spa Hoa Mai");
  });
});

describe("đúng thương hiệu, không lẫn nơi trùng tên", () => {
  const m = (t: string, url?: string, id = loDuc) => matchBrand(t, url, id);
  it("khớp khi có địa chỉ, điện thoại hoặc website", () => {
    expect(m("Ông chủ Phở Thìn Lò Đúc kể chuyện bỏ việc ổn định để mở quán").status).toBe("match");
    expect(m("Phở Thìn, gọi 024.3821.2709").status).toBe("match");
    expect(m("Phở Thìn, xem phothin13loduc.vn").status).toBe("match");
    expect(m("Trang chủ", "https://www.phothin13loduc.vn/menu").status).toBe("match");
  });
  it("nơi khác cùng tên thì không tính", () => {
    expect(m("Phở Thìn Bờ Hồ ba đời giữ nghề")).toMatchObject({ status: "unsure", conflict: true });
    expect(m("Phở Thìn Bờ Hồ khác Phở Thìn Lò Đúc thế nào")).toMatchObject({ status: "unsure", conflict: true });
    expect(m("Phở Thìn khai trương tại Đà Nẵng")).toMatchObject({ status: "unsure", conflict: true });
  });
  it("chỉ trùng tên thì chờ xác nhận, không nhắc tên thì bỏ", () => {
    expect(m("Phở Thìn đông khách")).toMatchObject({ status: "unsure" });
    expect(m("Phở Lý Quốc Sư").status).toBe("other");
    expect(m("Spa Hoa Mai", undefined, { names: ["Spa Hoa Mai"] }).status).toBe("unsure");
  });
  it("tên đường một chữ phải kèm số nhà", () => {
    const id = { names: ["Bún Ông Tám"], address: "20 Phố Huế, Hai Bà Trưng, Hà Nội" };
    expect(m("Bún Ông Tám, đặc sản Huế", undefined, id).status).toBe("unsure");
    expect(m("Bún Ông Tám, 20 phố Huế, Hà Nội", undefined, id).status).toBe("match");
  });
  it("báo chí: chỉ đếm bài đúng khách", () => {
    const r = classifyPress(
      [
        { title: "Ông chủ Phở Thìn Lò Đúc kể chuyện bỏ việc", link: "https://cafef.vn/a" },
        { title: "Phở Thìn Bờ Hồ ba đời giữ nghề", link: "https://nhandan.vn/b" },
      ],
      loDuc,
    );
    expect(r.big.map((h) => h.url)).toEqual(["https://cafef.vn/a"]);
    expect(r.unsure.map((h) => h.url)).toEqual(["https://nhandan.vn/b"]);
  });
});

describe("OTA đúng cơ sở", () => {
  const results = [
    { title: "La Siesta Premium Hang Be, Hanoi", link: "https://sp.booking.com/hotel/vn/la-siesta-classic-hang-be.html" },
    { title: "La Siesta Classic Ma May, Hanoi", link: "https://sp.booking.com/hotel/vn/hanoi-la-siesta.en-gb.html" },
  ];
  it("lấy đúng trang dù đường dẫn giữ tên cũ", () => {
    expect(hintFor("booking", results, maMay)).toMatchObject({ url: results[1].link });
    expect(hintFor("booking", results, maMay).unsure).toBeUndefined();
    expect(hintFor("booking", results, hangBe)).toMatchObject({ url: results[0].link });
    expect(hintFor("booking", [results[0]], maMay)).toEqual({ found: false });
  });
  it("trùng tên mà chưa rõ địa chỉ thì cảnh báo", () => {
    const h = hintFor("tripadvisor", [{ title: "PHO THIN, Hanoi - Tripadvisor", link: "https://www.tripadvisor.com/x" }], loDuc);
    expect(h.unsure).toBeTruthy();
    expect(describeHint(h, "Tripadvisor")).toContain("chưa chắc là của khách");
    const ok = hintFor("tripadvisor", [{ title: "PHO THIN, Hanoi - Tripadvisor", link: "https://www.tripadvisor.com/x", snippet: "13 Lo Duc, Hanoi" }], loDuc);
    expect(ok.found && !ok.unsure).toBe(true);
  });
});

describe("chấm điểm khi còn kết quả chưa xác nhận", () => {
  const criteria = parseCriteria([
    ["Mã", "Kênh", "Chỉ số", "Cách lấy dữ liệu", "Yếu", "Trung bình", "Mạnh", "Ghi chú"],
    ["PRESS-BIG", "Báo chí", "Báo lớn", "", "0", "1 - 3", "> 3", ""],
    ["BUDGET-SIGN", "Ngân sách", "Khả năng chi trả", "", "", "", "", "Phân loại: Có ngân sách, Chưa rõ"],
  ]);
  const hit = { title: "a", url: "u", source: "s" };
  const grade = (sure: number, unsure: number) => {
    const brandSignals: BrandSignals = {
      query: "x", pressBig: Array(sure).fill(hit), pressLocal: [], socialProfiles: [], competitorPress: null, checkedAt: 0,
      unsure: Array(unsure).fill({ ...hit, kind: "big", reason: "" }),
    };
    return evaluateCriteria(criteria, { name: "x", inputs: {}, business: {}, brandSignals } as unknown as Client);
  };
  it("chỉ tự chấm khi bài chưa xác nhận không làm đổi mức", () => {
    expect(grade(0, 1)[0]).toMatchObject({ level: "Không rõ", hint: expect.stringContaining("1 bài trùng tên") });
    expect(grade(1, 1)[0].level).toBe("Trung bình");
    expect(grade(0, 0)[0].level).toBe("Yếu");
    expect(grade(2, 2)[1]).toMatchObject({ value: "Chưa rõ", hint: expect.any(String) });
    expect(grade(4, 0)[1].category).toBe("Có ngân sách");
  });
});

it("không đo SEO của Facebook hay OTA thay cho website khách", () => {
  expect(ownDomain("https://www.facebook.com/phothin")).toBeNull();
  expect(ownDomain("https://www.abc.vn/x")).toBe("abc.vn");
});
