import { describe, expect, it } from "vitest";
import { clientTeam } from "@/lib/client-team";
import { buildFlowRow, latestScans, pickedByClaude, sortFlow, type FlowStepState } from "@/lib/flow";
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
  buildFlowRow({ client: c, team, request, results: evaluateCriteria(criteria, c), quote: null, busy: request?.status === "running", now });
const states = (r: ReturnType<typeof row>) => r.steps.map((s) => s.state) as FlowStepState[];

describe("team của khách", () => {
  it("theo người phụ trách, không theo người xem", () => {
    expect(clientTeam(client(), { serviceTeam: "x" }, { serviceTeam: "agency" })).toBe("x");
    expect(clientTeam(client({ scan: scan({ team: "x" }) }), undefined, { serviceTeam: "agency" })).toBe("x");
    expect(clientTeam(client(), undefined, undefined)).toBe("agency");
  });
});

describe("luồng dữ liệu", () => {
  it("Claude trên PC tự nhận, quét, gửi kết quả, sale kiểm", () => {
    const T = "todo", D = "done", G = "doing";
    expect(states(row(client(), null, T0))).toEqual([T, T, T, T, T, T, T]);
    expect(states(row(client(), req(), T0))).toEqual([D, G, T, T, T, T, T]);
    const auto = { startedAt: T0, promptCopiedAt: T0, runnerName: "PC" };
    const run = row(client(), req({ status: "running", promptPaused: ["tripadvisor"], ...auto }), T0 + H / 2);
    expect(states(run)).toEqual([D, D, G, T, T, T, T]);
    expect(run.steps[1].detail).toBe("Claude trên PC");
    expect(run.steps[2]).toMatchObject({ label: "Đang quét", detail: "Đã 30 phút. Bỏ qua: Tripadvisor" });
    expect(run.warnings).toEqual([]);

    const done = req({ status: "done", finishedAt: T0, ...auto });
    const wait = row(client({ scan: scan({ auto: true }) }), done, T0);
    expect(states(wait)).toEqual([D, D, D, D, G, T, T]);
    expect(wait.steps[3].detail).toBe("Claude tự gửi: 2 chỉ số, 0 không đọc được");
    const ok = row(client({ scan: scan({ auto: true }), business: { scanConfirmed: "r1" } }), done, T0);
    expect(states(ok)).toEqual([D, D, D, D, D, D, T]);
    expect(ok.steps[5].detail).toBe("2/2 tiêu chí có mức");
    expect(ok.warnings).toEqual([]);
  });

  it("nhận tay ở Hàng chờ thì ghi tên người, không ghi Claude trên PC", () => {
    const r = row(client(), req({ status: "running", startedAt: T0, promptCopiedAt: T0 + 1000, runnerName: "An" }), T0 + H);
    expect(r.steps[1].detail).toBe("An nhận tay");
    expect(pickedByClaude(req({ status: "running", startedAt: T0 }))).toBe(false);
  });

  it("cảnh báo khi kẹt ở từng bước", () => {
    expect(row(client(), req(), T0 + H).warnings[0]).toContain("Đã chờ 1 giờ");
    const behind = buildFlowRow({ client: client(), team: "agency", request: req(), results: [], quote: null, busy: true, now: T0 + H });
    expect(behind.warnings).toEqual([]);
    expect(row(client(), req({ status: "running", startedAt: T0 }), T0 + H / 2).warnings[0]).toContain("chưa lấy lệnh");
    const stuck = row(client(), req({ status: "running", startedAt: T0 }), T0 + 42 * H);
    expect(stuck.warnings).toHaveLength(1);
    expect(stuck.warnings[0]).toContain("Đã nhận 42 giờ mà chưa có kết quả");
    const agents = [{ key: "discover", state: "done" as const }, { key: "facebook", state: "running" as const }];
    const long = row(client(), req({ status: "running", startedAt: T0, promptCopiedAt: T0, progressAt: T0 + 3 * H, agents }), T0 + 3.5 * H);
    expect(long.warnings).toEqual([]);
    expect(long.steps.find((s) => s.key === "scanning")!.detail).toContain("(xong 1/2)");
    expect(row(client(), req({ status: "failed", note: "CAPTCHA" }), T0).warnings).toEqual(["Không quét được: CAPTCHA"]);
    const ok = { scan: scan(), business: { scanConfirmed: "r1" } };
    expect(row(client(ok), req({ status: "done", note: "Claude chưa trả 1 mã: A." }), T0).warnings).toEqual(["Claude chưa trả 1 mã: A."]);
    expect(row(client(ok), req({ status: "done" }), T0, "x").warnings[0]).toContain("Cần quét lại");
    expect(row(client({ scan: scan() }), req({ status: "done" }), T0 + 25 * H).warnings[0]).toContain("chờ sale kiểm");
  });

  it("quét lại: kết quả cũ không làm yêu cầu mới thành xong", () => {
    const r = row(client({ scan: scan({ requestId: "cu" }) }), req(), T0);
    expect(states(r)).toEqual(["done", "doing", "todo", "todo", "todo", "done", "todo"]);
    expect(r.steps[5].detail).toContain("lần quét trước");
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
