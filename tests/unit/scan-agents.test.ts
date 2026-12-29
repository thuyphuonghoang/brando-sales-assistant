// Quét theo từng agent: tìm kênh → mỗi nền tảng một agent → tổng hợp.
import { describe, expect, it } from "vitest";
import { runnerSetupPrompt } from "@/lib/runner";
import { channelOf, discoverPrompt, emptyPart, fillInputs, mergeParts, nextReady, parseAgentResult, pausesWhenBlocked, planAgents, platformPrompt, skipReason, summaryPrompt } from "@/lib/scan-agents";
import { parseCriteria } from "@/lib/sheets-parse";
import { evaluateCriteria } from "@/lib/standard";
import type { Client, FoundChannel, ScanAgent } from "@/lib/types";

const criteria = parseCriteria([
  ["Mã", "Kênh", "Chỉ số", "Cách lấy dữ liệu tự động", "Yếu", "Trung bình", "Mạnh", "Ghi chú", "Nguồn"],
  ["MAP-REV", "Google Maps", "Số review", "Google Places API", "< 100", "100 - 500", "> 1.000", "", ""],
  ["TRIP-REV", "Tripadvisor", "Số review", "", "< 30", "30 - 50", "> 100", "", ""],
  ["FB-FREQ", "Facebook", "Tần suất đăng bài", "", "< 3 bài/tuần", "3 - 5 bài/tuần", "", "", ""],
  ["FB-ADS", "Facebook", "Quảng cáo", "", "Không", "", "Có", "", ""],
  ["IG-FREQ", "Instagram", "Tần suất đăng bài", "", "< 3 bài/tuần", "3 - 5 bài/tuần", "", "", ""],
  ["TT-FOLLOW", "TikTok", "Người theo dõi", "Hồ sơ TikTok", "< 1.000", "1.000 - 10.000", "> 10.000", "", ""],
]);
const client = (inputs: Client["inputs"] = { website: "https://quan.vn" }) => ({ id: "c", name: "Quán Mẫu", industry: "F&B", inputs, business: {} }) as Client;
const FB: FoundChannel = { channel: "facebook", url: "https://facebook.com/quanmau", sure: true };
const json = (o: unknown) => "Kết quả:\n```json\n" + JSON.stringify(o) + "\n```";
const parse = (key: Parameters<typeof parseAgentResult>[0], o: unknown) => parseAgentResult(key, json(o), criteria, "Quán Mẫu");
const must = (key: Parameters<typeof parseAgentResult>[0], o: unknown) => {
  const r = parse(key, o);
  if (!r.ok) throw new Error(r.errors.join());
  return r;
};

describe("chia việc", () => {
  it("agent tìm kênh đứng đầu, mỗi nền tảng có tiêu chí một agent, tổng hợp đứng cuối", () => {
    expect(planAgents(criteria).map((a) => a.key)).toEqual(["discover", "maps", "facebook", "instagram", "tiktok", "summary"]);
  });
  it("bỏ qua nền tảng tạm ngừng hoặc không có kênh; agent tìm kênh hỏng thì vẫn chạy", () => {
    expect(skipReason("facebook", client(), [FB], [])).toBeNull();
    expect(skipReason("facebook", client(), [FB], ["facebook"])).toContain("tạm ngừng");
    expect(skipReason("instagram", client(), [FB], [])).toContain("không thấy kênh");
    expect(skipReason("instagram", client(), null, [])).toBeNull();
    expect(skipReason("maps", client(), [], [])).toBeNull();
    expect(skipReason("seo", client({}), [], [])).toContain("chưa có website");
  });
});

describe("thứ tự chạy", () => {
  const start = (agents: ScanAgent[], oneByOne = false) => {
    const out: string[] = [];
    for (let k = nextReady(agents, oneByOne); k; k = nextReady(agents, oneByOne)) {
      agents.find((a) => a.key === k)!.state = "running";
      out.push(k);
    }
    return out;
  };
  const plan = (...keys: string[]): ScanAgent[] => ["discover", ...keys, "summary"].map((key) => ({ key, state: "waiting" }));
  const done = (agents: ScanAgent[], key: string, state: ScanAgent["state"] = "done") => void (agents.find((a) => a.key === key)!.state = state);

  it("nhóm không cần tài khoản chạy cùng lúc, mạng xã hội lần lượt, tổng hợp sau cùng", () => {
    const a = plan("maps", "website", "facebook", "instagram", "tiktok", "ota", "google", "seo");
    expect(start(a)).toEqual(["discover"]);
    done(a, "discover");
    expect(start(a)).toEqual(["maps", "website", "facebook", "ota", "google", "seo"]);
    done(a, "maps");
    expect(start(a)).toEqual([]);
    done(a, "facebook", "failed");
    expect(start(a)).toEqual(["instagram"]);
    for (const k of ["website", "ota", "google", "seo", "instagram"]) done(a, k);
    expect(start(a)).toEqual(["tiktok"]);
    done(a, "tiktok");
    expect(start(a)).toEqual(["summary"]);
  });
  it("admin chọn từng agent một thì không chạy cùng lúc", () => {
    const a = plan("maps", "website");
    for (const k of ["discover", "maps", "website", "summary"]) {
      expect(start(a, true)).toEqual([k]);
      done(a, k);
    }
    expect(start(a, true)).toEqual([]);
  });
});

describe("lệnh từng agent", () => {
  it("agent tìm kênh có thông tin sale đưa, không mở Tripadvisor", () => {
    const p = discoverPrompt(client(), "agency", ["tiktok"]);
    for (const s of ["https://quan.vn", "tìm mọi kênh", "YouTube", "Không mở trang Tripadvisor", "Đang tạm ngừng, không mở: TikTok", '"agent": "discover"']) expect(p).toContain(s);
  });
  it("mỗi agent chỉ có tiêu chí, link và skill của nền tảng mình", () => {
    const p = platformPrompt("facebook", client(), criteria, "agency", [FB]);
    for (const s of ["Link cần đọc: https://facebook.com/quanmau", "- FB-FREQ", "- FB-ADS", "skill doc-facebook"]) expect(p).toContain(s);
    expect(p).not.toMatch(/- (MAP|IG|TT|TRIP)-|doc-instagram|chưa chắc đúng khách/);
    const maps = platformPrompt("maps", client(), criteria, "agency", []);
    for (const s of ["skill check-google-maps-thuong-hieu", "mở một thẻ mới cho riêng bạn", "Không mở Facebook, Instagram, TikTok"]) expect(maps).toContain(s);
    expect(p).not.toContain("Không mở Facebook");
  });
  it("kênh chưa chắc thì dặn đối chiếu trước; link sale nhập luôn thắng", () => {
    const unsure = { ...FB, sure: false };
    expect(platformPrompt("facebook", client(), criteria, "agency", [unsure])).toContain("chưa chắc đúng khách");
    const typed = platformPrompt("facebook", client({ fanpage: "https://facebook.com/that" }), criteria, "agency", [unsure]);
    expect(typed).toContain("Link cần đọc: https://facebook.com/that");
    expect(typed).not.toContain("chưa chắc đúng khách");
  });
  it("agent tổng hợp nhận số kèm mức app chấm", () => {
    const parts = { maps: must("maps", { chi_so: [{ ma: "MAP-REV", gia_tri: 62 }] }).part };
    const c = { ...client(), scan: { ...mergeParts(parts), team: "agency", requestId: "r" } } as unknown as Client;
    const p = summaryPrompt(client(), "agency", evaluateCriteria(criteria, c), parts);
    expect(p).toContain("- MAP-REV (Google Maps) Số review: 62. Mức Yếu");
    expect(p).not.toContain("FB-FREQ");
  });
  it("lệnh cài đặt chạy nhiều sub agent cùng lúc, mạng xã hội lần lượt, có đường lùi", () => {
    const p = runnerSetupPrompt("https://app.test/runner");
    for (const s of ["sub agent mới", "cùng lúc", "lần lượt từng cái", "bạn tự làm từng khung một", "ĐÃ NHẬN KẾT QUẢ", "bi_chan"]) expect(p).toContain(s);
  });
});

describe("kết quả từng agent", () => {
  it("nhận kênh theo tên miền, không theo chữ Claude ghi", () => {
    expect(channelOf("https://www.facebook.com/a", "instagram")).toBe("facebook");
    expect(channelOf("https://youtu.be/a")).toBe("youtube");
    expect(channelOf("https://zalo.me/123")).toBe("zalo");
    expect(channelOf("https://quan.vn", "website")).toBe("website");
    expect(channelOf("https://pasgo.vn/quan", "khác")).toBe("other");
    expect(channelOf("https://linktr.ee/quan", "website")).toBe("other");
  });
  it("kênh chưa chắc và tên khách lệch vào danh sách sale phải tích; link lạ bị từ chối", () => {
    const r = must("discover", { khach: "Tiệm Khác", kenh: [{ link: FB.url, khop: "Chân trang", chac_chan: true }, { link: "https://instagram.com/q", chac_chan: false }] });
    expect(r.part.channels).toHaveLength(2);
    expect(r.part.needsConfirm[0]).toContain("Tiệm Khác");
    expect(r.part.needsConfirm[1]).toContain("https://instagram.com/q");
    expect(parse("discover", { kenh: [{ link: "javascript:alert(1)" }] }).ok).toBe(false);
  });
  it("chỉ nhận mã của nền tảng mình, mã thiếu thành không rõ", () => {
    const r = must("facebook", { chi_so: [{ ma: "FB-FREQ", gia_tri: "2" }, { ma: "MAP-REV", gia_tri: 9 }] });
    expect(r.part.values).toEqual({ "FB-FREQ": { raw: "2", num: 2 } });
    expect(Object.keys(r.part.unknown!)).toEqual(["FB-ADS"]);
    expect(parse("facebook", { chi_so: [] }).ok).toBe(false);
    expect(parse("facebook", { agent: "maps", chi_so: [{ ma: "MAP-REV", gia_tri: 9 }] }).ok).toBe(false);
  });
  it("bị chặn: giữ số đã đọc, phần còn lại ghi lý do; mạng xã hội thì tạm ngừng, website một khách thì không", () => {
    const r = must("facebook", { chi_so: [{ ma: "FB-FREQ", gia_tri: 2 }], bi_chan: "Xác nhận bạn là người" });
    expect(r.blocked).toBe("Xác nhận bạn là người");
    expect(r.part.unknown!["FB-ADS"]).toContain("Xác nhận bạn là người");
    expect(must("facebook", { chi_so: [], bi_chan: "CAPTCHA" }).part.values).toEqual({});
    expect([pausesWhenBlocked("facebook"), pausesWhenBlocked("website")]).toEqual([true, false]);
  });
});

it("gộp các agent; một agent hỏng không làm mất số của agent khác", () => {
  const m = mergeParts({
    summary: must("summary", { nhan_dinh: "Ít review", van_de: [{ van_de: "V", giai_phap: "G" }] }).part,
    instagram: emptyPart("instagram", criteria, "Không mở được"),
    maps: must("maps", { chi_so: [{ ma: "MAP-REV", gia_tri: "1,2K" }], can_sale_xac_nhan: ["Hai hồ sơ"] }).part,
    discover: must("discover", { kenh: [{ link: FB.url, chac_chan: true }] }).part,
  });
  expect(m.values["MAP-REV"].num).toBe(1200);
  expect(m.unknown).toEqual({ "IG-FREQ": "Không mở được" });
  expect(m).toMatchObject({ summary: "Ít review", needsConfirm: ["Hai hồ sơ"], problems: [{ problem: "V", solution: "G" }] });
  expect(m.raw.indexOf("Agent Tìm kênh")).toBeLessThan(m.raw.indexOf("Agent Google Maps"));
});

it("điền link còn trống, không ghi đè link sale nhập, bỏ kênh chưa chắc", () => {
  const found: FoundChannel[] = [FB, { channel: "website", url: "https://khac.vn", sure: true }, { channel: "tiktok", url: "https://tiktok.com/@q", sure: false }, { channel: "youtube", url: "https://youtube.com/@q", sure: true }];
  expect(fillInputs({ website: "https://quan.vn", tiktok: "" }, found, true)).toEqual({ website: "https://quan.vn", fanpage: FB.url });
  expect(fillInputs({}, found).tiktok).toBe("https://tiktok.com/@q");
});
