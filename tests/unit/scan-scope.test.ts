import { describe, expect, it } from "vitest";
import { buildScanPrompt } from "@/lib/scan";
import { mergeScan, scannedAt, scanParts, scopeCriteria, splitScan } from "@/lib/scan-scope";
import type { Client, Criterion, ScanResult } from "@/lib/types";

const c = (code: string) => ({ code, channel: "", label: code }) as Criterion;
const criteria = ["MAP-REV", "TRIP-REV", "WEB-SSL", "WEB-CTA", "FB-FREQ"].map(c);
const codes = (cs: Criterion[]) => cs.map((x) => x.code);

function scan(p: Partial<ScanResult>): ScanResult {
  return { values: {}, unknown: {}, summary: "", problems: [], needsConfirm: [], team: "agency", requestId: "r", pastedAt: 1, pastedBy: "u", pastedByName: "U", ...p };
}

describe("tách phần quét", () => {
  it("website riêng, các kênh khác riêng, Tripadvisor không nằm trong phần nào", () => {
    expect(codes(scopeCriteria(criteria, "web"))).toEqual(["WEB-SSL", "WEB-CTA"]);
    expect(codes(scopeCriteria(criteria, "other"))).toEqual(["MAP-REV", "FB-FREQ"]);
    expect(codes(scopeCriteria(criteria, null))).not.toContain("TRIP-REV");
  });
  it("có link website thì hai phần; không có link hoặc không có tiêu chí website thì một phần cho người chạy", () => {
    expect(splitScan(criteria, "https://a.vn")).toEqual(["web", "other"]);
    expect(splitScan(criteria, " ")).toEqual([null]);
    expect(splitScan([c("MAP-REV")], "https://a.vn")).toEqual([null]);
    expect(splitScan([c("WEB-SSL"), c("TRIP-REV")], "https://a.vn")).toEqual(["web"]);
  });
});

describe("lệnh theo phần", () => {
  const client = { name: "Spa Sen", inputs: { website: "https://spasen.vn", mapsUrl: "https://maps.app.goo.gl/x" } } as unknown as Client;
  it("phần website không đưa link Maps hay skill mạng xã hội", () => {
    const p = buildScanPrompt(client, scopeCriteria(criteria, "web"), "agency", [], "web");
    expect(p).toContain("https://spasen.vn");
    expect(p).not.toContain("maps.app.goo.gl");
    expect(p).not.toContain("doc-facebook");
    expect(p).not.toContain("MAP-REV");
  });
  it("phần người chạy có Maps, không có website và Tripadvisor", () => {
    const p = buildScanPrompt(client, scopeCriteria(criteria, "other"), "agency", [], "other");
    expect(p).toContain("maps.app.goo.gl");
    expect(p).not.toContain("https://spasen.vn");
    expect(p).not.toContain("TRIP-REV");
    expect(p).toContain("Không mở Tripadvisor");
  });
});

describe("gộp kết quả hai phần", () => {
  const other = mergeScan(null, scan({ values: { "MAP-REV": { raw: "50", num: 50 } }, summary: "Maps yếu", pastedAt: 10 }), "other");
  const both = mergeScan(other, scan({ values: { "WEB-SSL": { raw: "Có" } }, unknown: { "WEB-CTA": "Không tải" }, summary: "Web ổn", pastedAt: 20 }), "web", { checkedAt: 30, checkedByName: "Lan" });

  it("giữ số của phần kia, mỗi phần giữ ngày riêng", () => {
    expect(Object.keys(both.values).sort()).toEqual(["MAP-REV", "WEB-SSL"]);
    expect(scannedAt(both, "MAP-REV")).toBe(10);
    expect(scannedAt(both, "WEB-SSL")).toBe(20);
    expect(scanParts(both).map((p) => p.key)).toEqual(["web", "other"]);
    expect(both.parts?.web?.checkedByName).toBe("Lan");
    expect(both.summary).toBe("Web ổn\n\nMaps yếu");
  });
  it("quét lại một phần thì thay hết mã của phần đó", () => {
    const again = mergeScan(both, scan({ values: { "WEB-CTA": { raw: "3", num: 3 } }, pastedAt: 40 }), "web");
    expect(again.values["WEB-SSL"]).toBeUndefined();
    expect(again.unknown["WEB-CTA"]).toBeUndefined();
    expect(again.values["MAP-REV"].num).toBe(50);
  });
  it("kết quả cũ chưa tách phần vẫn giữ số ngoài phần vừa quét", () => {
    const old = scan({ values: { "WEB-SSL": { raw: "Không" }, "TRIP-REV": { raw: "9" }, "FB-FREQ": { raw: "2" } }, summary: "Cũ", pastedAt: 5 });
    const m = mergeScan(old, scan({ values: { "WEB-SSL": { raw: "Có" } }, summary: "Mới", pastedAt: 20 }), "web");
    expect(m.values["WEB-SSL"].raw).toBe("Có");
    expect(m.values["FB-FREQ"].raw).toBe("2");
    expect(m.values["TRIP-REV"].raw).toBe("9");
    expect(scannedAt(m, "FB-FREQ")).toBe(5);
    expect(scanParts(m).map((p) => p.key)).toEqual(["web", "all"]);
  });
  it("khách đổi team thì thay toàn bộ", () => {
    expect(Object.keys(mergeScan(both, scan({ team: "x", values: { "WEB-SSL": { raw: "Có" } } }), "web").values)).toEqual(["WEB-SSL"]);
  });
});
