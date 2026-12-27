import { describe, expect, it } from "vitest";
import { clientTeam } from "@/lib/client-team";
import { buildFlowRow, latestScans, sortFlow, type FlowStepState } from "@/lib/flow";
import { toPresentation } from "@/lib/present";
import { parseCriteria } from "@/lib/sheets-parse";
import { evaluateCriteria } from "@/lib/standard";
import type { Client, ScanRequest, ScanResult } from "@/lib/types";

const criteria = parseCriteria([
  ["Mã", "Kênh", "Chỉ số", "Cách lấy dữ liệu tự động", "Yếu", "Trung bình", "Mạnh", "Ghi chú", "Nguồn"],
  ["MAP-REV", "Google Maps", "Số review", "Google Maps", "< 100", "100 - 500", "> 500", "", ""],
  ["TT-FOLLOW", "TikTok", "Người theo dõi", "Hồ sơ TikTok", "< 1.000", "1.000 - 10.000", "> 10.000", "", ""],
]);
const H = 3_600_000;
const T0 = 1_000 * H;

const scan = (o: Partial<ScanResult> = {}): ScanResult => ({
  values: { "MAP-REV": { raw: "50", num: 50 }, "TT-FOLLOW": { raw: "20K", num: 20_000 } },
  unknown: {},
  summary: "NHAN-DINH-NOI-BO",
  problems: [
    { problem: "Mới có 50 review", solution: "Xin review sau mỗi hoá đơn. Tăng 37% khách trong 1 tháng." },
    { problem: "Mất 999 khách mỗi tháng", solution: "x" },
  ],
  needsConfirm: ["XAC-NHAN-NOI-BO"],
  team: "agency",
  requestId: "r1",
  pastedAt: T0,
  pastedBy: "u",
  pastedByName: "Chạy",
  ...o,
});
const client = (o: Partial<Client> = {}): Client => ({
  id: "c1", name: "Khách", industry: "F&B", inputs: {}, ownerId: "u", ownerName: "U", collaboratorIds: [], teamId: "t", status: "research",
  sections: { company_info: {}, online_presence: {}, competitors: {}, industry_notes: {}, meeting_notes: {} },
  business: {}, createdAt: 0, updatedAt: 0, ...o,
});
const req = (o: Partial<ScanRequest> = {}): ScanRequest => ({
  id: "r1", kind: "scan", clientId: "c1", clientName: "Khách", serviceTeam: "agency", status: "waiting", requestedBy: "u", requestedByName: "U", createdAt: T0, ...o,
});
const row = (c: Client, request: ScanRequest | null, now: number, team: "agency" | "x" = "agency") =>
  buildFlowRow({ client: c, team, request, results: evaluateCriteria(criteria, c), quote: null, now });
const states = (r: ReturnType<typeof row>) => r.steps.map((s) => s.state) as FlowStepState[];

describe("team của khách", () => {
  it("theo người phụ trách, không theo người xem", () => {
    expect(clientTeam(client(), { serviceTeam: "x" }, { serviceTeam: "agency" })).toBe("x");
    expect(clientTeam(client({ scan: scan({ team: "x" }) }), undefined, { serviceTeam: "agency" })).toBe("x");
    expect(clientTeam(client(), undefined, undefined)).toBe("agency");
  });
});

describe("luồng dữ liệu", () => {
  it("đi đúng từng bước", () => {
    expect(states(row(client(), null, T0))).toEqual(["todo", "todo", "todo", "todo", "todo", "todo"]);
    expect(states(row(client(), req(), T0))).toEqual(["done", "doing", "todo", "todo", "todo", "todo"]);
    expect(states(row(client(), req({ status: "running", startedAt: T0 }), T0))).toEqual(["done", "done", "doing", "todo", "todo", "todo"]);
    expect(states(row(client(), req({ status: "running", startedAt: T0, promptCopiedAt: T0 }), T0))).toEqual(["done", "done", "done", "doing", "todo", "todo"]);
    const done = row(client({ scan: scan() }), req({ status: "done", startedAt: T0, promptCopiedAt: T0, promptPaused: ["tripadvisor"], finishedAt: T0 }), T0);
    expect(states(done)).toEqual(["done", "done", "done", "done", "done", "todo"]);
    expect(done.warnings).toEqual([]);
    expect(done.steps[2].detail).toBe("Lệnh bỏ qua: Tripadvisor");
    expect(done.steps[4].detail).toBe("2/2 tiêu chí có mức");
  });

  it("cảnh báo khi kẹt ở từng bước", () => {
    expect(row(client(), req(), T0 + 5 * H).warnings[0]).toContain("Đã chờ 5 giờ");
    expect(row(client(), req({ status: "running", startedAt: T0 }), T0 + H / 2).warnings[0]).toContain("chưa ghi nhận việc sao chép");
    expect(row(client(), req({ status: "running", startedAt: T0, promptCopiedAt: T0 }), T0 + 3 * H).warnings[0]).toContain("chưa có kết quả");
    expect(row(client(), req({ status: "failed", note: "CAPTCHA" }), T0).warnings).toEqual(["Không quét được: CAPTCHA"]);
    expect(row(client({ scan: scan() }), req({ status: "done", note: "Claude chưa trả 1 mã: A." }), T0).warnings).toEqual(["Claude chưa trả 1 mã: A."]);
    expect(row(client({ scan: scan() }), req({ status: "done" }), T0, "x").warnings[0]).toContain("Cần quét lại");
  });

  it("quét lại: kết quả cũ không làm yêu cầu mới thành xong", () => {
    const r = row(client({ scan: scan({ requestId: "cu" }) }), req(), T0);
    expect(states(r)).toEqual(["done", "doing", "todo", "todo", "done", "todo"]);
    expect(r.steps[4].detail).toContain("lần quét trước");
  });

  it("lấy yêu cầu quét mới nhất, bỏ câu hỏi và yêu cầu đã huỷ; khách có cảnh báo lên đầu", () => {
    const m = latestScans([req({ id: "a" }), req({ id: "b", createdAt: T0 + 1 }), req({ id: "c", createdAt: T0 + 2, status: "cancelled" }), req({ id: "d", createdAt: T0 + 3, kind: "question" })]);
    expect(m.get("c1")?.id).toBe("b");
    const ok = row(client({ id: "ok" }), req({ createdAt: T0 + 5 * H }), T0 + 5 * H);
    const bad = row(client({ id: "bad" }), req(), T0 + 5 * H);
    expect(sortFlow([ok, bad]).map((r) => r.client.id)).toEqual(["bad", "ok"]);
  });
});

describe("trình bày từ kết quả Claude quét", () => {
  it("có điểm và vấn đề, bỏ câu có số không đo được, không lộ ghi chú nội bộ", () => {
    const p = toPresentation(client({ scan: scan(), business: { scanConfirmed: scan().requestId } }), null, { criteria, stats: [], cases: [], packages: [], prices: [], team: "agency" });
    expect(p.score).toBe(50);
    expect(p.scorecard.map((r) => r.result).sort()).toEqual(["Chưa đạt", "Đạt"]);
    expect(p.problems).toEqual([{ title: "Mới có 50 review", detail: "Xin review sau mỗi hoá đơn." }]);
    expect(JSON.stringify(p)).not.toMatch(/NOI-BO/);
  });
});
