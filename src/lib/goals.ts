// Bước 3: mục tiêu khách chọn quyết định tiêu chí nào được đưa lên và case nào được xét trước.
// Bảng dưới theo tài liệu "Bảng và logic" anh Hoàng đã duyệt. Leader đổi được bằng cột "Mục tiêu" ở tab Tiêu chí.
import { slugify } from "./sheets-parse";
import { levelOptions, suggestCase } from "./standard";
import type { CaseDef, CaseSuggestion, Client, Criterion, CriterionResult, GoalKey, ServiceTeam } from "./types";

type Focus = Exclude<GoalKey, "both">;

export const GOALS: Record<ServiceTeam, { key: GoalKey; label: string; hint: string }[]> = {
  agency: [
    { key: "awareness", label: "Tăng nhận diện", hint: "Nhiều người biết và tìm thấy khách hơn" },
    { key: "conversion", label: "Tăng chuyển đổi", hint: "Người đã thấy thì gọi, đặt bàn, đặt lịch" },
    { key: "both", label: "Cả hai", hint: "Làm nhận diện song song với chuyển đổi" },
  ],
  x: [
    { key: "seo", label: "Đẩy SEO kỹ thuật", hint: "Website, từ khóa, backlink, Maps local" },
    { key: "brand", label: "Đẩy thương hiệu", hint: "Báo chí, entity, giao diện website" },
  ],
};
export const goalLabel = (g?: GoalKey | null) => Object.values(GOALS).flat().find((x) => x.key === g)?.label ?? "Chưa chọn";
/** Mục tiêu đã lưu nhưng thuộc team khác (khách đổi người phụ trách) thì coi như chưa chọn. */
export const goalFor = (team: ServiceTeam, g?: GoalKey | null): GoalKey | null => (g && GOALS[team].some((x) => x.key === g) ? g : null);

const CASES: Record<Focus, string[]> = { awareness: ["A1", "A6"], conversion: ["A2", "A3", "A4", "A5"], seo: ["X1", "X2", "X4"], brand: ["X3"] };

const CRITERIA: Record<ServiceTeam, Partial<Record<Focus | "all", string[]>>> = {
  agency: {
    awareness: ["MAP-POST", "MAP-NAME", "MAP-VERIFIED", "MAP-PHOTO", "MAP-LANG", "TRIP-VERIFIED", "TRIP-RANK", "TRIP-PHOTO", "TRIP-CARE", "FB-STATUS", "FB-FREQ", "FB-CONTENT", "IG-FREQ", "IG-CONTENT", "WEB-EXIST", "WEB-SCHEMA"],
    conversion: ["MAP-REPLY", "MAP-LOW", "MAP-MENU", "MAP-BOOK", "WEB-SSL", "WEB-MOBILE", "WEB-DESKTOP", "WEB-BOOK", "WEB-MENU", "WEB-PHONE"],
    all: ["MAP-REV", "MAP-RATING", "TRIP-REV", "OTA-REV"],
  },
  x: {
    seo: ["SEO-DR", "SEO-AS", "SEO-TRAFFIC", "WEB-POSTS", "SEO-BL-RATIO", "PRESS-LOCAL", "WEB-HEADING", "WEB-IMG", "WEB-MOBILE", "WEB-DESKTOP", "WEB-CTA", "WEB-STICKY", "MAP-REV", "MAP-POST", "MAP-VERIFIED", "MAP-PHOTO"],
    brand: ["PRESS-BIG", "WEB-DESIGN", "WEB-DMCA"],
    all: ["ENTITY", "WEB-BLOG"],
  },
};
/** Tiêu chí Leader nêu trong bảng case: luôn hiện trước. */
const LEADER_FIRST = ["MAP-REV", "MAP-POST", "MAP-RATING", "TRIP-VERIFIED", "FB-STATUS", "WEB-EXIST", "OTA-REV", "SEO-DR", "SEO-AS", "SEO-TRAFFIC", "WEB-POSTS", "WEB-BLOG", "ENTITY", "PRESS-BIG", "PRESS-LOCAL", "SEO-BL-RATIO"];

/** Cột "Mục tiêu" (tuỳ chọn) ghi chữ: "Nhận diện", "Chuyển đổi", "SEO", "Thương hiệu", "Cả hai". */
export function parseGoals(text: string): (Focus | "all")[] {
  const t = slugify(text);
  if (!t) return [];
  if (t.includes("ca-hai") || t.includes("tat-ca")) return ["all"];
  const out: Focus[] = [];
  if (/nhan-(dien|biet)/.test(t)) out.push("awareness");
  if (t.includes("chuyen-doi")) out.push("conversion");
  if (t.includes("seo")) out.push("seo");
  if (t.includes("thuong-hieu")) out.push("brand");
  return out;
}

export function criterionServes(c: Pick<Criterion, "code" | "goals">, team: ServiceTeam, goal: GoalKey): boolean {
  const set = c.goals ? parseGoals(c.goals) : (Object.entries(CRITERIA[team]) as [Focus | "all", string[]][]).filter(([, codes]) => codes.includes(c.code)).map(([k]) => k);
  if (goal === "both") return set.length > 0;
  return set.includes("all") || set.includes(goal);
}

/** Case có phục vụ mục tiêu không. Mã lạ (sheet thêm case mới) thì đọc cột "Nhóm dịch vụ"; không rõ thì vẫn xét. */
export function caseServes(c: Pick<CaseDef, "code" | "group">, goal: GoalKey): boolean {
  if (goal === "both") return true;
  const listed = (Object.entries(CASES) as [Focus, string[]][]).filter(([, codes]) => codes.includes(c.code)).map(([k]) => k);
  const set = listed.length ? listed : parseGoals(c.group ?? "");
  return set.length === 0 || set.includes("all") || set.includes(goal);
}

export interface GoalCase {
  /** Case dùng cho Bước 4 và 5: sale đã chọn, không thì case app tự chọn trong mục tiêu. */
  code: string | null;
  chosenBySale: boolean;
  inGoal: CaseSuggestion;
  /** Case khớp nhất nhưng nằm ngoài mục tiêu: hiện cả hai để sale quyết. */
  outside: string | null;
}

export function pickCase(cases: CaseDef[], results: CriterionResult[], client: Client, goal: GoalKey): GoalCase {
  const inGoal = suggestCase(cases.filter((c) => caseServes(c, goal)), results, client);
  const overall = suggestCase(cases, results, client);
  const best = overall.pick && !cases.some((c) => c.code === overall.pick && caseServes(c, goal)) ? overall.pick : null;
  const saved = cases.find((c) => c.code === client.business?.caseCode)?.code ?? null;
  return { code: saved ?? (best ? null : inGoal.pick), chosenBySale: !!saved, inGoal, outside: best };
}

export interface GoalFindings {
  strengths: CriterionResult[];
  /** true = khách chưa có mục nào Mạnh, danh sách là các mục Trung bình ("Nền có sẵn"). */
  strengthsAreBase: boolean;
  weaknesses: CriterionResult[];
  unknown: CriterionResult[];
}

export function findingsForGoal(criteria: Criterion[], results: CriterionResult[], client: Client, team: ServiceTeam, goal: GoalKey): GoalFindings {
  const byCode = new Map(criteria.map((c) => [c.code, c]));
  const localNeed = results.find((r) => r.code === "LOCAL-NEED");
  const need = slugify(client.business?.criteria?.["LOCAL-NEED"] || localNeed?.category || "");
  const rank = (code: string) => {
    const i = LEADER_FIRST.indexOf(code);
    return i < 0 ? LEADER_FIRST.length : i;
  };
  const rows = results
    .filter((r) => {
      const c = byCode.get(r.code);
      if (!c || !criterionServes(c, team, goal)) return false;
      // Team X chỉ xét Maps khi ngành cần khách local.
      return !(team === "x" && r.code.startsWith("MAP-") && need !== "co");
    })
    .sort((a, b) => rank(a.code) - rank(b.code));
  const at = (l: CriterionResult["level"]) => rows.filter((r) => r.level === l);
  const strong = at("Mạnh");
  const mid = at("Trung bình");
  const base = strong.length === 0;
  return {
    strengths: base ? mid : strong,
    strengthsAreBase: base,
    weaknesses: [...at("Yếu"), ...(base ? [] : mid)],
    // Tiêu chí sheet chưa có ngưỡng thì hỏi thêm cũng không chấm được mức, nên không đưa vào danh sách cần hỏi.
    unknown: at("Không rõ").filter((r) => levelOptions(byCode.get(r.code)!).length > 0),
  };
}
