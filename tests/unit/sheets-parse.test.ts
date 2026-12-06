import { describe, expect, it } from "vitest";

describe("ngành mặc định khi chưa có sheet ngành", () => {
  it("6 ngành theo case, checklist lấy từ tab Tiêu chí", async () => {
    const { defaultIndustries, parseCriteria } = await import("@/lib/sheets-parse");
    const criteria = parseCriteria([
      ["Mã", "Kênh", "Chỉ số", "Cách lấy dữ liệu tự động", "Yếu", "Trung bình", "Mạnh", "Ghi chú"],
      ["MAP-REV", "Google Maps", "Số review", "Places", "< 100", "100 - 500", "> 1.000", ""],
      ["AREA", "Khu vực", "Khu vực kinh doanh", "Map", "", "", "", "Phân loại: khu phố Tây"],
    ]);
    const list = defaultIndustries(criteria);
    expect(list.map((i) => i.name)).toContain("Spa, làm đẹp");
    expect(list.at(-1)!.name).toBe("Khác");
    expect(new Set(list.map((i) => i.id)).size).toBe(list.length);
    expect(list[0].checklist).toEqual([
      { item_code: "MAP-REV", label: "Google Maps: Số review", how_to_check: "Yếu: < 100 · Trung bình: 100 - 500 · Mạnh: > 1.000", weight: 1 },
      { item_code: "AREA", label: "Khu vực: Khu vực kinh doanh", how_to_check: "Phân loại: khu phố Tây", weight: 1 },
    ]);
  });
});

describe("Bộ chuẩn Team X", () => {
  it("X - Case: dòng 'Chung cho case' là case, các dòng sau là trường hợp theo mức", async () => {
    const { parseCases } = await import("@/lib/sheets-parse");
    const { xCaseRows } = await import("@/server/fixtures/sheets");
    const cases = parseCases(xCaseRows);
    expect(cases).toHaveLength(1);
    const x1 = cases[0];
    expect(x1.code).toBe("X1");
    expect(x1.name).toBe("Website mới hoặc yếu");
    expect(x1.signals).toContain("SEO-DR = Yếu");
    expect(x1.situation).toBe("Website mới, traffic thấp");
    expect(x1.variants?.map((v) => [v.code, v.tier])).toEqual([
      ["X1-T", "Tiết kiệm"],
      ["X1-C", "Cơ bản"],
    ]);
    expect(x1.variants?.[0].solution).toContain("3 GP");
  });

  it("tab Case Agency (một dòng mỗi case) không có trường hợp con", async () => {
    const { parseCases } = await import("@/lib/sheets-parse");
    const { caseRows } = await import("@/server/fixtures/sheets");
    const cases = parseCases(caseRows);
    expect(cases.map((c) => c.code)).toEqual(["M1", "M2"]);
    expect(cases.every((c) => c.variants === undefined)).toBe(true);
  });

  it("X - Bảng giá đọc theo tiêu đề tiếng Việt; mã dùng chung giữ giá Agency khi gộp", async () => {
    const { mergePrices, parsePrices, parseStandardPrices, parseStandardPackages } = await import("@/lib/sheets-parse");
    const { priceRows, xPriceRows, xPackageRows } = await import("@/server/fixtures/sheets");
    const x = parseStandardPrices(xPriceRows);
    expect(x.errors).toEqual([]);
    expect(x.items.find((p) => p.code === "KW-50")).toMatchObject({ name: "Nghiên cứu bộ 50 từ khóa", group: "SEO", unit: "Bộ", price: 1200000 });
    const agency = parsePrices(priceRows).items;
    const all = mergePrices(agency, x.items);
    expect(all.filter((p) => p.code === "GBP-OPT")).toHaveLength(1);
    expect(all.find((p) => p.code === "GBP-OPT")!.price).toBe(3500000);
    const pk = parseStandardPackages(xPackageRows, all, "X - Gói");
    expect(pk.errors).toEqual([]);
    expect(pk.items.map((p) => [p.code, p.caseCode, p.tier, p.fixedTotal])).toEqual([
      ["X1-T", "X1", "Tiết kiệm", 5500000],
      ["X1-C", "X1", "Cơ bản", 7300000],
    ]);
  });

  it("gói Team X báo lỗi khi mã DV thiếu trong bảng giá, kèm tên tab", async () => {
    const { parseStandardPackages } = await import("@/lib/sheets-parse");
    const { xPackageRows } = await import("@/server/fixtures/sheets");
    const pk = parseStandardPackages(xPackageRows, [], "X - Gói");
    expect(pk.errors[0]).toMatch(/^Tab X - Gói hàng \d+: mã KW-50/);
  });
});
