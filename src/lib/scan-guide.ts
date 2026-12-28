// Claude đọc từng tiêu chí ở đâu và đọc thế nào. Cột "Cách lấy dữ liệu" của Bộ chuẩn viết cho API của app
// ("Google Places API", "Sales nhập tay"), Claude trên trình duyệt không làm theo được, nên có hướng dẫn riêng ở đây.
// Ngưỡng Yếu / Trung bình / Mạnh vẫn lấy từ Bộ chuẩn. Mã mới chưa có hướng dẫn thì dùng cột của Bộ chuẩn.
import type { Criterion, ServiceTeam } from "./types";

/** Các nền tảng Claude quét. key dùng cho công tắc tạm ngừng; skill là tên skill trên tài khoản Claude của người chạy.
 * Lệnh một lượt (người chạy làm tay) không gắn skill check-google*: chúng trả phiếu cho sale, khác khuôn JSON. Khi quét theo
 * từng agent thì có gắn, giới hạn ở các bước đọc: xem AGENT_SKILL trong scan-agents.ts. */
export const SCAN_PLATFORMS = [
  { key: "maps", label: "Google Maps" },
  { key: "website", label: "Website và PageSpeed" },
  { key: "facebook", label: "Facebook và Thư viện quảng cáo", skill: "doc-facebook" },
  { key: "instagram", label: "Instagram", skill: "doc-instagram" },
  { key: "tiktok", label: "TikTok", skill: "doc-tiktok" },
  { key: "ota", label: "Booking, Agoda" },
  { key: "google", label: "Google và báo chí" },
  { key: "seo", label: "Ahrefs, Semrush qua kết nối" },
] as const;
export type ScanPlatform = (typeof SCAN_PLATFORMS)[number]["key"];

const BY_CODE: [RegExp, ScanPlatform][] = [
  [/^(MAP-|AREA$|LOCAL-NEED$)/, "maps"],
  [/^WEB-/, "website"],
  [/^FB-/, "facebook"],
  [/^IG-/, "instagram"],
  [/^(TT|TIKTOK)-/, "tiktok"],
  [/^OTA/, "ota"],
  [/^SEO-(DR|AS|TRAFFIC|BACKLINK|BL-RATIO)$/, "seo"],
  [/^(SEO-|PRESS-|COMP-|ENTITY|BUDGET-)/, "google"],
];

/** Nền tảng phải mở để đọc một tiêu chí. Mã lạ thì đoán theo tên kênh, không đoán được thì null. */
export function platformOf(c: Pick<Criterion, "code" | "channel">): ScanPlatform | null {
  const hit = BY_CODE.find(([re]) => re.test(c.code));
  if (hit) return hit[1];
  const ch = c.channel.toLowerCase();
  return SCAN_PLATFORMS.find((p) => p.label.toLowerCase().split(/, | và /).some((w) => ch.includes(w)))?.key ?? null;
}

/** App tự tính từ tiêu chí khác, không bắt Claude đọc. */
const COMPUTED = new Set(["SEO-BL-RATIO", "BUDGET-SIGN"]);
/** Anh Hoàng chốt 28/12: Claude không vào Tripadvisor, sale tự mở trang và nhập. */
const byHand = (code: string) => code.startsWith("TRIP-");
export const scanCriteria = (criteria: Criterion[]) => criteria.filter((c) => !COMPUTED.has(c.code) && !byHand(c.code));
export const NO_OPEN = "Không mở trang Tripadvisor, Ahrefs, Semrush; Ahrefs và Semrush chỉ dùng qua công cụ kết nối (connector) đã gắn vào tài khoản Claude này.";
const SEO_CONNECTOR = "Ghi tên công cụ vào don_vi. Chưa có kết nối, hết lượt hoặc bị từ chối thì để null, khong_ro ghi \"chưa đo được\" kèm lý do, không lấy số từ nguồn khác";

const POST_RATE = "Đếm bài trong 28 ngày gần nhất, không tính bài ghim, chia 4, ghi số bài mỗi tuần. Trang đăng dày, 7 ngày gần nhất đã trên 5 bài, thì dừng cuộn, ghi số bài của 7 ngày đó và ghi rõ trong don_vi";
const NINE = "Xem 9 bài gần nhất: màu, khung, chữ và kiểu ảnh có thống nhất không";
const ADS = "Mở Thư viện quảng cáo của Meta, tìm đúng tên trang, quốc gia Việt Nam, xem có quảng cáo đang chạy không";
const PHOTOS = "Xem khoảng 20 ảnh, kiểm có đủ 4 nhóm sản phẩm, không gian, nhân viên, khách hàng không";

const GUIDE: Record<string, string> = {
  "MAP-REV": "Đọc tổng số review trên hồ sơ, chỉ ghi số",
  "MAP-RATING": "Đọc điểm sao trung bình trên hồ sơ, chỉ ghi số",
  "MAP-REPLY": "Mở tab Đánh giá, sắp theo Mới nhất, xem 20 review, ghi phần trăm review có chủ trả lời (chỉ số, không tự xếp mức)",
  "MAP-LOW": "Đọc biểu đồ phân bố sao; ước lượng phần trăm review 1 đến 3 sao trên tổng số (chỉ số, không tự xếp mức)",
  "MAP-POST": "Mở mục Thông tin cập nhật của chủ sở hữu, đếm bài trong 30 ngày gần nhất, chỉ ghi số. Bài cũ hơn 7 ngày ghi ngày tháng thay vì \"ngày trước\", vẫn phải đếm. Đã đếm được 30 bài thì dừng",
  "MAP-NAME": "Đọc tên hồ sơ, xem có viết hoa toàn bộ hoặc nhồi từ khóa không",
  "MAP-LANG": "Xem 20 review mới nhất, ghi các ngôn ngữ và số review mỗi ngôn ngữ",
  "MAP-VERIFIED": "Hồ sơ còn dòng \"Xác nhận chủ sở hữu doanh nghiệp này\" là chưa xác minh; không còn dòng đó và chủ có trả lời hoặc đăng bài là đã xác minh; còn lại để null",
  "MAP-PHOTO": PHOTOS,
  "MAP-MENU": "Mở tab Thực đơn hoặc Dịch vụ: có món kèm giá dạng chữ mới là Có, ảnh chụp thực đơn là Chưa có",
  "MAP-BOOK": "Xem hồ sơ có nút đặt bàn, đặt lịch hoặc đặt phòng không",
  "MAP-COMPETE": "Tìm cùng ngành quanh địa chỉ khách, lấy số review của 5 nơi gần nhất, tính số giữa: từ 500 là cao, 100 đến 499 là trung bình, dưới 100 là thấp",
  AREA: "Xem địa chỉ và ngôn ngữ review để chọn nhóm khu vực",
  "LOCAL-NEED": "Xem loại hình trên Google Maps: khách phải tới tận nơi dùng dịch vụ thì là Có",
  "FB-FREQ": POST_RATE,
  "FB-ADS": ADS,
  "FB-STATUS": "Xem ngày bài gần nhất, ảnh bìa, giới thiệu và trả lời bình luận để chọn mức",
  "FB-CONTENT": NINE,
  "IG-FREQ": POST_RATE,
  "IG-ADS": ADS,
  "IG-CONTENT": NINE,
  "OTA-REV": "Mở trang của khách trên Booking.com và Agoda, ghi số review của trang có nhiều hơn, chỉ ghi số. Khách không làm lưu trú thì để null",
  "WEB-EXIST": "Mở website, xem có vào được và có nội dung không",
  "WEB-SSL": "Xem địa chỉ có https và trình duyệt không báo Không an toàn",
  "WEB-MOBILE": "Mở pagespeed.web.dev, chạy trang chủ, đọc điểm Hiệu suất ở thẻ Thiết bị di động. Lần đầu báo không phân giải được URL thì bấm Phân tích lại một lần",
  "WEB-DESKTOP": "Ở cùng kết quả pagespeed.web.dev, đọc điểm Hiệu suất ở thẻ Máy tính",
  "WEB-BOOK": "Tìm nút hoặc form đặt bàn, đặt lịch, đặt phòng",
  "WEB-MENU": "Tìm trang thực đơn hoặc bảng giá dạng chữ có giá",
  "WEB-PHONE": "Tìm số điện thoại bấm gọi được",
  "WEB-SCHEMA": "Mở validator.schema.org, chạy trang chủ, xem có khai báo doanh nghiệp (LocalBusiness, Organization hoặc loại con) không",
  "WEB-POSTS": "Mở sitemap của website và đếm URL bài viết; không có sitemap thì tìm site:tên-miền trên Google và ghi số ước lượng, chỉ ghi số",
  "WEB-BLOG": "Xem menu có mục blog hoặc tin tức không",
  "WEB-HEADING": "Xem trang chủ và 5 trang khác, mỗi trang đếm thẻ H1 và H2",
  "WEB-CTA": "Đếm số loại nút kêu gọi trên trang chủ: gọi, Zalo, Messenger, đặt lịch, form. Chỉ ghi số",
  "WEB-IMG": "Cuộn hết trang chủ, xem có ảnh nào không hiện không",
  "WEB-STICKY": "Cuộn trang chủ, xem thanh menu có đứng yên ở trên không",
  "WEB-DMCA": "Tìm huy hiệu hoặc link dmca.com ở chân trang",
  "WEB-OUTLINK": "Đếm link sang tên miền khác trên trang chủ không có rel nofollow, chỉ ghi số",
  "WEB-DESIGN": "Xem trang chủ và 2 trang dịch vụ trên khổ máy tính và điện thoại, chọn mức theo mô tả",
  ENTITY: "Tìm tên thương hiệu trong dấu ngoặc kép trên Google, đếm hồ sơ mạng xã hội và danh bạ đúng thương hiệu trong 2 trang đầu. Dưới 5 hồ sơ thì ghi số đó; từ 5 trở lên thì để null và ghi số đếm được ở khong_ro để sale kiểm, vì Google không hiện hết",
  "SEO-DR": `Lấy Domain Rating của tên miền website qua kết nối Ahrefs, chỉ ghi số. ${SEO_CONNECTOR}`,
  "SEO-AS": `Lấy Authority Score của tên miền website qua kết nối Semrush, chỉ ghi số. ${SEO_CONNECTOR}`,
  "SEO-TRAFFIC": `Lấy organic traffic mỗi tháng của tên miền qua kết nối Ahrefs, không có thì Semrush, chỉ ghi số. ${SEO_CONNECTOR}`,
  "SEO-BACKLINK": `Lấy tổng số backlink đang sống ở cùng công cụ vừa lấy traffic, chỉ ghi số. ${SEO_CONNECTOR}`,
  "SEO-KW-RANK": "Tìm trên Google dịch vụ chính kèm thành phố của khách, xem website khách nằm ở vị trí nào",
  "PRESS-BIG": "Tìm tên thương hiệu trong dấu ngoặc kép trên Google Tin tức và 2 trang đầu Google thường (Tin tức hay sót báo tỉnh), đếm bài trên báo trung ương nói đúng thương hiệu, chỉ ghi số",
  "PRESS-LOCAL": "Cùng kết quả đó, đếm bài trên báo tỉnh và trang linkdo, chỉ ghi số",
  "PRESS-RECENT": "Ghi tên báo và ngày của bài gần nhất, không ghi giá",
  "COMP-PRESS": "Tìm 3 đối thủ cùng ngành gần khách, xem Google Tin tức 6 tháng gần đây có bài về họ không",
  "COMP-CHANNELS": "So website, số bài báo và hồ sơ mạng xã hội của khách với 3 đối thủ đó",
};

export const howToRead = (c: Criterion) => GUIDE[c.code] ?? c.how;
export const hasGuide = (code: string) => code in GUIDE || COMPUTED.has(code);

/** Link nên có theo team, để Bước 1 nhắc sale. Thiếu thì Claude tự tìm theo tên. */
export const TEAM_LINKS: Record<ServiceTeam, { need: ("mapsUrl" | "website" | "fanpage" | "instagram" | "booking" | "agoda")[]; placeholder: string }> = {
  agency: {
    need: ["mapsUrl", "fanpage", "website", "instagram"],
    placeholder: "Google Maps, Fanpage, Website, Instagram, Tripadvisor; khách lưu trú thì thêm Booking, Agoda. Dán nhiều link một lần cũng được.",
  },
  x: {
    need: ["website", "mapsUrl"],
    placeholder: "Website là link quan trọng nhất, thêm Google Maps. Fanpage và mạng xã hội giúp Claude tìm đúng thương hiệu.",
  },
};
