import type { SpeedResult } from "./pagespeed";
import type { SiteSeo } from "./site-seo";
import type { BrandSignals } from "./brand-signals";
import type { SeoMetrics } from "./seo-metrics";
// Mô hình dữ liệu Firestore. Xem thêm firestore.rules và CLAUDE.md.

export type Role = "sales" | "lead" | "admin";

/** Team dịch vụ của sales: Agency (Map, Trip, social…) hoặc Team X (SEO, báo, entity). Khác với teamId (nhóm của trưởng nhóm). */
export type ServiceTeam = "agency" | "x";
export const SERVICE_TEAMS: ServiceTeam[] = ["agency", "x"];
export const SERVICE_TEAM_LABELS: Record<ServiceTeam, string> = { agency: "Team Agency", x: "Team X" };
export const SERVICE_TEAM_HINTS: Record<ServiceTeam, string> = {
  agency: "Google Maps, Tripadvisor, Booking, Fanpage, KOC — tiêu chí, case A1–A6 và gói Tiết kiệm / Premium / VIP.",
  x: "SEO website, báo chí, entity, Google Maps local — tiêu chí, case X1–X4 và gói 5 mức Tiết kiệm → VIPP.",
};

export interface AppUser {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string | null;
  role: Role;
  teamId: string;
  /** Thiếu = chưa chọn: sau đăng nhập app hỏi sales chọn team. */
  serviceTeam?: ServiceTeam;
  active: boolean;
  /** false = tài khoản mới đang chờ admin duyệt. Thiếu field (user cũ) = đã duyệt. */
  approved?: boolean;
  createdAt?: number;
  approvedBy?: string | null;
  approvedAt?: number | null;
  /** Người chạy cố định: người duy nhất dùng PC văn phòng để chạy Claude quét từng khách trong Hàng chờ. Admin bật ở /admin. */
  runner?: boolean;
}

/** User cũ không có field `approved` được coi là đã duyệt. */
export function isApproved(u: Pick<AppUser, "approved">): boolean {
  return u.approved !== false;
}

/** Nhãn nguồn bắt buộc cho mọi thông tin hiển thị. */
export type SourceLabel = "Thu thập" | "AI nhận định" | "Sales nhập" | "Claude quét";

export const SECTION_KEYS = [
  "company_info",
  "online_presence",
  "competitors",
  "industry_notes",
  "meeting_notes",
] as const;
/** Mục tiêu tư vấn: Agency (awareness, conversion, both), Team X (seo, brand). */
export type GoalKey = "awareness" | "conversion" | "both" | "seo" | "brand";
export type SolutionKey = "situation" | "problem" | "cause" | "solution" | "plan";

export interface AgreedInfo {
  /** Kênh và việc khách đồng ý triển khai. */
  scope: string;
  budget: number | null;
  timeline: string;
  decisionMaker: string;
  note: string;
  basis: string;
  at: number;
  byName: string;
}

export type ConcernTopic = "price" | "result" | "decider" | "other";
export interface FollowUp {
  quoteId: string;
  version: number;
  state: "sent" | "considering" | "won" | "lost";
  topic?: ConcernTopic | null;
  note?: string | null;
  /** Ngày hẹn liên hệ lại. */
  nextAt?: number | null;
  sentAt: number;
  expiresAt: number;
  updatedAt: number;
  byName: string;
}

export type SectionKey = (typeof SECTION_KEYS)[number];

export const SECTION_LABELS: Record<SectionKey, string> = {
  company_info: "Thông tin doanh nghiệp",
  online_presence: "Hiện diện trực tuyến",
  competitors: "Đối thủ",
  industry_notes: "Ghi chú ngành",
  meeting_notes: "Ghi chú gặp",
};

export type ClientStatus = "research" | "assessed" | "meeting" | "quoted" | "won" | "lost";
export const CLIENT_STATUS_LABELS: Record<ClientStatus, string> = {
  research: "Đang research",
  assessed: "Đã nhận định",
  meeting: "Đã gặp",
  quoted: "Đã báo giá",
  won: "Chốt",
  lost: "Không chốt",
};

export interface ClientInputs {
  website?: string;
  mapsUrl?: string;
  fanpage?: string;
  taxCode?: string;
  tiktok?: string;
  instagram?: string;
  tripadvisor?: string;
  booking?: string;
  agoda?: string;
}

export interface PlaceInfo {
  placeId: string;
  name: string;
  category?: string;
  address?: string;
  hours?: string[];
  description?: string;
  phone?: string;
  website?: string;
  photoCount?: number;
  /** Tên tài nguyên ảnh Places (places/…/photos/…), tối đa 6 — dùng để phân loại ảnh. */
  photoRefs?: string[];
  reviewCount?: number;
  rating?: number;
  recentReviews?: { author?: string; rating?: number; text: string; time?: string }[];
  actionButtons?: string[];
  location?: { lat: number; lng: number };
  primaryType?: string;
  /** Nguồn: "places" = Google Places API; "serper" = Google Maps qua Serper.dev; "gemini-maps" = Gemini đọc Google Maps (số liệu có thể lệch). */
  source?: "places" | "serper" | "gemini-maps";
  googleMapsUri?: string;
}

/** Dữ liệu Google Maps lấy qua Outscraper (nhãn "Thu thập"). Trường thiếu = Outscraper không trả. */
export interface MapsExtra {
  verified?: boolean;
  /** Số review theo sao: { "1": 3, "2": 1, … "5": 120 }. */
  reviewsPerScore?: Record<string, number>;
  /** Số bài viết chủ sở hữu trong 30 ngày gần nhất và tổng số bài Outscraper đọc được. */
  postsLast30?: number;
  postsTotal?: number;
  latestPostAt?: number;
  photosCount?: number;
  menuLink?: string;
  bookingLinks?: string[];
  /** Review mới nhất (tối đa ~20) kèm trả lời của chủ. */
  reviews?: { rating?: number; text: string; ownerAnswer?: string; at?: number }[];
  checkedAt: number;
  error?: string;
}

export type PhotoGroup = "sản phẩm" | "không gian" | "nhân viên" | "khách hàng";

export interface PhotoAudit {
  /** Số ảnh thuộc từng nhóm. */
  groups: Partial<Record<PhotoGroup, number>>;
  checked: number;
  checkedAt: number;
  error?: string;
}

export interface OtaHint {
  found: boolean;
  url?: string;
  reviews?: number;
  /** Thứ hạng trong khu vực (Tripadvisor), vd. 12 trên 345. */
  rank?: number;
  rankOf?: number;
  rating?: number;
  snippet?: string;
  /** Có giá trị = mới trùng tên, chưa chắc là cơ sở của khách; ghi lý do để sales kiểm tra. */
  unsure?: string;
}

export interface OtaHints {
  tripadvisor?: OtaHint;
  booking?: OtaHint;
  agoda?: OtaHint;
  checkedAt: number;
  error?: string;
}

/** Kết quả tra Google bằng Gemini (Grounding with Google Search), nhãn "Thu thập". */
export interface WebResearch {
  /** Tóm tắt những gì tìm được trên Google; rỗng khi lỗi. */
  summary: string;
  /** Các trang Google dùng làm nguồn (link chuyển hướng của Google + tên miền). */
  sources: { title: string; url: string }[];
  /** Các câu Gemini đã tìm trên Google. */
  queries: string[];
  model: string;
  checkedAt: number;
  error?: string;
}

/** Kết quả khám website của khách (nhãn "Thu thập"). */
export interface WebsiteAudit {
  url: string;
  finalUrl?: string;
  reachable: boolean;
  https: boolean;
  status?: number;
  title?: string;
  description?: string;
  hasViewport: boolean;
  hasPhone: boolean;
  hasBooking: boolean;
  hasMenu: boolean;
  hasPrices: boolean;
  hasSchema: boolean;
  social: Partial<Record<"facebook" | "instagram" | "tiktok" | "tripadvisor" | "youtube" | "zalo", string>>;
  wordCount: number;
  /** Điểm hiệu năng mobile của Google PageSpeed (0–100); null khi không đo được. */
  mobileScore: number | null;
  /** Kết quả PageSpeed chi tiết cho điện thoại và máy tính (bản thu thập cũ không có). */
  speed?: { mobile: SpeedResult; desktop: SpeedResult };
  /** Khám sâu cho Team X: sitemap, heading, CTA, ảnh lỗi, DMCA, link ra ngoài, menu cố định. */
  seo?: SiteSeo | null;
  checkedAt: number;
  error?: string;
}

export interface Client {
  id: string;
  name: string;
  /** Tên đã chuẩn hoá (bỏ dấu, hoa thường) để phát hiện hồ sơ trùng. Hồ sơ cũ có thể chưa có. */
  nameKey?: string;
  industry: string;
  inputs: ClientInputs;
  ownerId: string;
  ownerName: string;
  collaboratorIds: string[];
  teamId: string;
  /** Admin chọn team cho khách lúc tạo hồ sơ. Không có thì khách theo team của người phụ trách. Chỉ server ghi. */
  serviceTeam?: ServiceTeam;
  status: ClientStatus;
  /** Các section cộng tác — mỗi field lưu riêng bằng update dotted-path. */
  sections: {
    company_info: Record<string, string>;
    online_presence: Record<string, string>;
    competitors: Record<string, string>;
    industry_notes: Record<string, string>;
    meeting_notes: Record<string, string>;
  };
  /** Thông tin sales nhập ở bước Research. */
  business: {
    goals?: string;
    budget?: number | null;
    investment?: number | null;
    decisionMaker?: string;
    timeline?: string;
    /** Bước 3: mục tiêu tư vấn sale chọn cùng khách. */
    goal?: GoalKey | "";
    /** Bước 3: case sale chọn; trống = theo case app gợi ý. */
    caseCode?: string;
    /** requestId của lần quét mà sale đã xác nhận đúng thương hiệu (Bước 2). */
    scanConfirmed?: string;
    /** Câu trả lời của khách cho tab "Câu hỏi nhu cầu", theo số thứ tự câu ("q1", "q2"…). */
    answers?: Record<string, string>;
    /** Bước 4: phần sale sửa cho khách này; mục trống dùng bản app soạn. basis = đầu vào lúc sửa. */
    solution?: Partial<Record<SolutionKey, string>> & { basis?: string };
    /** Bước 4: điều hai bên đã thống nhất, làm căn cứ soạn báo giá. */
    agreed?: AgreedInfo | null;
    /** Giá trị sales nhập cho các tiêu chí Bộ chuẩn, theo mã (vd. "MAP-POST": "Yếu", "TRIP-REV": "42"). */
    criteria?: Record<string, string>;
  };
  /** Dữ liệu thu thập từ Places API (nhãn "Thu thập"). */
  place?: PlaceInfo | null;
  competitors?: PlaceInfo[];
  website?: WebsiteAudit | null;
  /** Tra Google (Gemini + Google Search) về doanh nghiệp: báo chí, mạng xã hội, đánh giá ngoài Maps. */
  webResearch?: WebResearch | null;
  /** Lý do không thu thập được Google Maps (vd. chưa có khoá Places). */
  mapsError?: string | null;
  /** Dữ liệu Maps mà Places API không có (xác minh, phân bố sao, bài viết, phản hồi review…) — từ Outscraper. */
  mapsExtra?: MapsExtra | null;
  /** Phân loại ảnh Google Maps bằng Gemini (MAP-PHOTO). */
  photoAudit?: PhotoAudit | null;
  /** Gợi ý Tripadvisor / Booking / Agoda đọc từ đoạn trích kết quả Google — sales xác nhận trước khi dùng. */
  otaHints?: OtaHints | null;
  /** Team X: bài báo, hồ sơ mạng xã hội, báo của đối thủ tìm qua Google (Serper). */
  brandSignals?: BrandSignals | null;
  /** Team X: DR / backlink / traffic tự nhiên của website khách (DataForSEO). */
  seoMetrics?: SeoMetrics | null;
  /** Kết quả người chạy cố định dán từ Claude in Chrome (Hàng chờ quét). Ưu tiên sau Sales nhập, trước số app tự đo. */
  scan?: ScanResult | null;
  /** Tình hình báo giá mới nhất đã gửi; chỉ server ghi, dùng để nhắc sale. */
  followUp?: FollowUp | null;
  researchedAt?: number | null;
  createdAt: number;
  updatedAt: number;
}

// ---------- Hàng chờ quét (Claude in Chrome trên PC văn phòng) ----------
/** scan = quét hiện trạng các kênh của khách; question = câu hỏi thêm của sale về khách đã quét. */
export type ScanKind = "scan" | "question";
export type ScanStatus = "waiting" | "running" | "done" | "failed" | "cancelled";
export const SCAN_STATUS_LABELS: Record<ScanStatus, string> = {
  waiting: "Chờ",
  running: "Đang quét",
  done: "Xong",
  failed: "Không quét được",
  cancelled: "Đã huỷ",
};

/** Một yêu cầu trong collection scanQueue. Chỉ server ghi; mọi tài khoản đã duyệt đọc được để biết số thứ tự. */
export interface ScanRequest {
  id: string;
  kind: ScanKind;
  clientId: string;
  clientName: string;
  /** Team dịch vụ của khách (theo người phụ trách) lúc gửi: quyết định checklist tiêu chí trong mẫu lệnh. */
  serviceTeam: ServiceTeam;
  question?: string;
  answer?: string;
  status: ScanStatus;
  requestedBy: string;
  requestedByName: string;
  createdAt: number;
  startedAt?: number | null;
  finishedAt?: number | null;
  runnerId?: string | null;
  runnerName?: string | null;
  /** Lý do không quét được, hoặc cảnh báo của khối kết quả lúc lưu. */
  note?: string | null;
  /** Lúc người chạy bấm "Sao chép lệnh cho Claude" gần nhất, và các nền tảng lệnh đó dặn không mở. */
  promptCopiedAt?: number | null;
  promptPaused?: string[] | null;
  /** Các agent của lượt quét này, theo thứ tự chạy: tìm kênh → từng nền tảng → tổng hợp. Không có khi người chạy làm tay. */
  agents?: ScanAgent[] | null;
  /** Lúc giao việc hoặc nhận kết quả của một agent gần nhất: quét theo từng agent thì tính "kẹt" từ mốc này. */
  progressAt?: number | null;
}

/** discover = agent tìm kênh; summary = agent tổng hợp; còn lại là khoá nền tảng trong SCAN_PLATFORMS. */
export type ScanAgentState = "waiting" | "running" | "done" | "failed" | "skipped";
/** Trạng thái một agent. Cả đội đọc được nên chỉ có tiến độ và lý do, số đọc được nằm ở clients/{id}/scanRuns (chỉ server). */
export interface ScanAgent {
  key: string;
  state: ScanAgentState;
  startedAt?: number | null;
  finishedAt?: number | null;
  /** Số lần đã giao; quá giới hạn thì bỏ qua để các agent sau còn chạy. */
  tries?: number;
  note?: string | null;
  /** Ví dụ "3 kênh", "4 chỉ số, 1 không rõ". */
  info?: string | null;
}

/** Một kênh agent đầu tiên tìm được của thương hiệu. */
export interface FoundChannel {
  /** Khoá kênh: website, maps, facebook, instagram, tiktok, youtube, threads, zalo, linkedin, x, booking, agoda, tripadvisor, other. */
  channel: string;
  url: string;
  /** Dấu hiệu khớp với khách (địa chỉ, điện thoại, link trên website…). */
  evidence?: string;
  /** false = chưa chắc đúng thương hiệu, sale phải xem. */
  sure: boolean;
}

/** config/scan: công tắc của Hàng chờ quét, chỉ admin đổi (qua server). */
export interface ScanConfig {
  /** Nền tảng đang tạm ngừng sau khi bị chặn: mẫu lệnh dặn Claude không mở, chỉ số ghi không rõ. */
  pausedPlatforms: string[];
  /** false = tắt nút "Thu thập dữ liệu" (Places, Serper, Outscraper, PageSpeed, DataForSEO, Gemini tra Google). Thiếu = bật. */
  apiResearch?: boolean;
  /** false = tắt "Tạo nhận định (AI)" bằng Gemini; dùng nhận định từ kết quả Claude quét. Thiếu = bật. */
  geminiAssessment?: boolean;
  /** true = Claude trên PC không nhận việc mới (admin tạm dừng ở trang Hàng chờ). */
  runnerPaused?: boolean;
  /** true = giao từng sub agent một, dùng khi các agent chạy cùng lúc tranh nhau Chrome trên PC. */
  oneByOne?: boolean;
  updatedAt?: number;
  updatedBy?: string;
}

/** config/runner: dấu vết Claude trên PC xem Hàng chờ, để cả đội biết khi PC ngừng chạy. Chỉ server ghi. */
export interface RunnerState {
  lastCheckAt?: number;
  nextCheckAt?: number;
  lastDoneAt?: number;
}

/** Một chỉ số Claude đọc trên màn hình. raw giữ nguyên chữ (vd. "1,2K"); num là số đã đổi khi đọc được. */
export interface ScanValue {
  raw: string;
  num?: number;
  unit?: string;
}

/** Khối kết quả quét đã kiểm khuôn, lưu ở clients/{id}.scan. */
export interface ScanResult {
  /** Chỉ số theo mã tiêu chí Bộ chuẩn. */
  values: Record<string, ScanValue>;
  /** Mã Claude không đọc được, kèm lý do (vd. "Trang đòi đăng nhập"). */
  unknown: Record<string, string>;
  /** Nhận định ngắn của Claude, chỉ dùng số vừa đọc. */
  summary: string;
  problems: { problem: string; solution: string }[];
  /** Điểm Claude ghi cần sale xác nhận (vd. chưa chắc đúng trang). */
  needsConfirm: string[];
  /** Các kênh agent tìm kênh thấy của thương hiệu. */
  channels?: FoundChannel[];
  team: ServiceTeam;
  requestId: string;
  pastedAt: number;
  pastedBy: string;
  pastedByName: string;
  /** true = Claude trên PC tự nộp, chưa có người xem: sale phải xác nhận trước khi dùng. */
  auto?: boolean;
}

// ---------- Catalog (cache từ Google Sheets) ----------
export interface PriceItem {
  code: string;
  name: string;
  group: string;
  description: string;
  unit: string;
  price: number;
  effective_from: string;
}

/** Một tiêu chí trong tab "Tiêu chí" của Bộ chuẩn. Ngưỡng giữ nguyên chữ trong sheet (vd. "< 100"). */
export interface Criterion {
  code: string;
  channel: string;
  label: string;
  how: string;
  weak: string;
  mid: string;
  strong: string;
  note: string;
  /** Cột "Tính điểm": "Không" → chỉ hiển thị làm thông tin (khu vực, ngôn ngữ, chạy quảng cáo…), không vào điểm hiện diện. Thiếu = tính. */
  scored?: boolean;
  /** Cột "Mục tiêu" (tuỳ chọn): Leader ghi mục tiêu mà tiêu chí phục vụ. Trống = theo bảng trong src/lib/goals.ts. */
  goals?: string;
  /** Cột "Trọng số" (vd. 3, 0,5). Thiếu hoặc không đọc được = 1. */
  weight?: number;
}

export type CriterionLevel = "Yếu" | "Trung bình" | "Mạnh" | "Không rõ";

export interface CriterionResult {
  code: string;
  channel: string;
  label: string;
  level: CriterionLevel;
  /** Giá trị đo được hoặc sales nhập, dạng chữ để hiển thị. */
  value?: string;
  evidence: string;
  source: "Thu thập" | "Sales nhập" | "Claude quét" | "Chưa có dữ liệu";
  /** Tiêu chí phân loại (AREA…): nhóm app tự gợi ý khi sales chưa chọn. */
  category?: string;
  /** Gợi ý chưa đủ tin cậy để tự chấm (vd. số review Tripadvisor đọc từ Google) — sales xác nhận rồi nhập. */
  hint?: string;
  /** false = dòng chỉ để tham khảo, không vào điểm (cột "Tính điểm" = Không). */
  scored?: boolean;
  /** Số app tự đo (dùng cho điều kiện case dạng số, vd. "PRESS-BIG 0 - 3"). */
  num?: number;
}

export interface CaseMatch {
  code: string;
  name: string;
  matched: string[];
  failed: string[];
  unchecked: string[];
  /** Tỷ lệ điều kiện khớp trên số điều kiện kiểm được (0–1). */
  ratio: number;
}

export interface CaseSuggestion {
  /** Case được chọn tự động; null khi chưa đủ dữ liệu hoặc hoà → sales/trưởng nhóm chọn. */
  pick: string | null;
  needsReview: boolean;
  reason: string;
  candidates: CaseMatch[];
}

/** Một "case" khách hàng trong Bộ chuẩn (tab Case): A1…A6. */
export interface CaseDef {
  code: string;
  name: string; // ngành tham chiếu
  signals: string; // điều kiện nhận diện (theo tab Tiêu chí)
  group: string; // nhóm dịch vụ: Nhận biết / Chuyển đổi…
  goal: string; // mục tiêu tư vấn
  /** Khung tư vấn (tab Case): Hiện trạng → Vấn đề → Vì sao chọn giải pháp → Kết quả → Hiệu quả dài hạn. Trống nếu sheet chưa có. */
  situation?: string;
  problem?: string;
  /** Cột "Nguyên nhân" (tuỳ chọn). */
  cause?: string;
  why?: string;
  result?: string;
  longTerm?: string;
  /** Tab "X - Case": mỗi case có nhiều trường hợp theo mức ngân sách (X1-T … X1-X). Tab Case Agency không có. */
  variants?: CaseVariant[];
}

/** Một trường hợp trong case Team X (một dòng dưới dòng "Chung cho case"). */
export interface CaseVariant {
  code: string; // vd. X1-T, trùng mã gói trong tab X - Gói
  tier: string;
  fit: string; // Phù hợp khi
  solution: string;
  result: string;
  longTerm: string;
}

/** Gói chuẩn theo case × mức (tab Gói của Bộ chuẩn), vd. A1-T = case A1, mức Tiết kiệm. */
export interface StandardPackage {
  code: string;
  caseCode: string;
  tier: string; // Tiết kiệm / Cơ bản / Premium / VIP / VIPP
  items: { code: string; quantity: number; note?: string }[];
  /** Tổng phần giá cố định (chưa VAT), tính từ bảng giá đã đồng bộ. */
  fixedTotal: number;
  /** Số hạng mục giá linh hoạt (đơn giá 0 trong bảng giá = báo giá riêng). */
  flexibleCount: number;
  /** Cột "Gửi báo giá" của sheet (không còn dùng để chặn gửi — sales tự gửi mọi báo giá). */
  autoSend: boolean;
}

/** Một câu trong tab "Câu hỏi nhu cầu" (Agency) hoặc "X - Câu hỏi nhu cầu". */
export interface NeedQuestion {
  id: string; // "q1"
  text: string;
  /** Các lựa chọn ở cột "Kiểu trả lời"; trống = trả lời tự do. */
  options: string[];
  use: string;
}

export interface RuleRow {
  industry: string; // "*" = mọi ngành
  problem_code: string;
  service_codes: string[];
}

export interface ChecklistItem {
  item_code: string;
  label: string;
  how_to_check: string;
  weight: number;
}

export interface Industry {
  id: string;
  name: string;
  checklist: ChecklistItem[];
}

export interface StatItem {
  id: string;
  industry: string;
  stat_text: string;
  value: string;
  source_name: string;
  source_url: string;
  year: number | string;
}

// ---------- Nhận định ----------
export type CheckResult = "Đạt" | "Chưa đạt" | "Không rõ";
export type FunnelStage = "BIẾT" | "HIỂU" | "TIN" | "MUA";

export interface StatRef {
  statId: string;
  text: string;
  source_name: string;
  source_url: string;
  year: number | string;
}

export interface Assessment {
  scorecard: { item_code: string; label: string; result: CheckResult; evidence: string; weight: number }[];
  score: number; // 0..100, tính từ trọng số
  competitorComparison: string;
  funnelGap: FunnelStage | "Không rõ";
  funnelReason: string;
  problems: { problem_code: string; title: string; detail: string; statIds: string[] }[];
  opportunities: string[];
  pitch4T: { tacDung: string; tuongXung: string; tinTuong: string; tangTruong: string };
  objections: { objection: string; response: string }[];
  stats: StatRef[];
  removedSentences?: number;
}

export interface AssessmentDoc {
  ai: Assessment; // bản AI gốc
  edited: Assessment | null; // bản sales đã sửa
  model: string;
  generatedAt: number;
  generatedBy: string;
  editedAt?: number | null;
  editedBy?: string | null;
}

// ---------- Ghi chú gặp ----------
export interface MeetingNote {
  id: string;
  date: string;
  feedback: string;
  realObjections: string;
  customerTier4T: "Tác dụng" | "Tương xứng" | "Tin tưởng" | "Tăng trưởng" | "";
  decisionMaker: string;
  nextStep: string;
  nextDate: string;
  authorId: string;
  authorName: string;
  createdAt: number;
}

// ---------- Báo giá ----------
/** "pending_approval" chỉ còn ở báo giá cũ (trước khi bỏ bước duyệt) và được xử lý như Nháp. */
export type QuoteStatus = "draft" | "pending_approval" | "sent" | "superseded" | "accepted" | "rejected";
export const QUOTE_STATUS_LABELS: Record<QuoteStatus, string> = {
  draft: "Nháp",
  pending_approval: "Nháp",
  sent: "Đã gửi",
  superseded: "Đã thay bằng bản mới",
  accepted: "Đồng ý",
  rejected: "Từ chối",
};

export function isDraft(status: QuoteStatus): boolean {
  return status === "draft" || status === "pending_approval";
}

export interface QuoteLine {
  code: string;
  name: string;
  description: string;
  unit: string;
  quantity: number;
  unitPrice: number; // snapshot tại thời điểm tạo
  amount: number;
  priceEffectiveFrom: string;
  /** true = giá sale đã thoả thuận với khách cho dịch vụ giá linh hoạt (bảng giá không có đơn giá). */
  agreedPrice?: boolean;
}

export interface QuoteTotals {
  subtotal: number;
  discountPercent: number;
  discountAmount: number;
  afterDiscount: number;
  vatPercent: number;
  vatAmount: number;
  total: number;
}

export interface Quote {
  id: string;
  clientId: string;
  version: number;
  status: QuoteStatus;
  packageName: string;
  lines: QuoteLine[];
  totals: QuoteTotals;
  showBenefits: boolean;
  benefits: { text: string; stat?: StatRef }[];
  paymentTerms: string;
  timeline: string;
  validityDays: number;
  issueDate: string;
  validUntil: string;
  clientSnapshot: { name: string; industry: string; address?: string; phone?: string };
  ownerName: string;
  ownerEmail: string;
  createdBy: string;
  createdAt: number;
  pdfUrl?: string | null;
  docUrl?: string | null;
  driveFolderUrl?: string | null;
  approvedBy?: string | null;
  approvedAt?: number | null;
  /** Soạn lại từ phiên bản nào, theo yêu cầu của khách. */
  revisedFrom?: number | null;
  sentAt?: number | null;
  /** Lý do khách từ chối. */
  rejectReason?: string | null;
}

export interface PackageOption {
  tier: "Cơ bản" | "Khuyến nghị" | "Toàn diện";
  items: { code: string; quantity: number }[];
  solves: string[]; // problem titles
  estimatedTotal: number;
}
