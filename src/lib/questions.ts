// Câu gợi ý cho sales với các chỉ số app không tự đo được (hoặc chưa đo được lần này): tự xem ở đâu và hỏi khách câu gì.
// Thuần logic, dùng ở thẻ Bộ chuẩn. Mã nào không có ở đây thì dùng cột "Cách lấy dữ liệu" của tab Tiêu chí.
import type { Client } from "./types";

export interface Ask {
  /** Sales tự kiểm tra thế nào. */
  check?: string;
  /** Câu hỏi khách khi không tự kiểm tra được. */
  ask?: string;
}

export const ASKS: Record<string, Ask> = {
  "MAP-POST": { check: "Mở Maps, tab Cập nhật: đếm bài đăng 30 ngày gần nhất", ask: "Anh/chị có ai phụ trách đăng bài lên Google Maps không, bao lâu đăng một lần?" },
  "MAP-REPLY": { check: "Mở Maps, xem 20 review mới nhất có bao nhiêu review chủ quán trả lời" },
  "MAP-LOW": { check: "Mở Maps, bấm vào điểm sao để xem phân bố 1–5 sao" },
  "MAP-VERIFIED": { check: "Mở Maps: hồ sơ có dòng \"Bạn có phải chủ doanh nghiệp này?\" là chưa xác minh", ask: "Anh/chị đã đăng nhập quản lý hồ sơ Google Maps của quán chưa?" },
  "MAP-MENU": { check: "Mở Maps, tab Thực đơn: dạng chữ có giá thì chọn Mạnh, chỉ có ảnh chụp thì chọn Yếu" },
  "MAP-PHOTO": { check: "Mở Maps, tab Ảnh: có đủ ảnh sản phẩm, không gian, nhân viên, khách hàng không" },
  "TRIP-VERIFIED": { check: "Mở trang Tripadvisor: có nhãn \"Đã xác nhận\" / \"Claimed\" là đã xác minh; không tìm thấy trang thì chọn Yếu (chưa tạo)", ask: "Quán đã có trang Tripadvisor và đã đăng nhập quản lý chưa?" },
  "TRIP-RANK": { check: "Mở trang Tripadvisor: xem dòng \"#… trên … nhà hàng/khách sạn tại …\" rồi nhập số thứ hạng" },
  "TRIP-REV": { check: "Mở trang Tripadvisor: nhập tổng số review" },
  "TRIP-PHOTO": { check: "Mở trang Tripadvisor, mục Ảnh: có đủ 4 nhóm ảnh không" },
  "TRIP-CARE": { check: "Mở trang Tripadvisor: review gần đây có chủ trả lời không, có ảnh/bài mới trong 3 tháng không", ask: "Có ai đang chăm trang Tripadvisor của quán không?" },
  "FB-FREQ": { check: "Mở Fanpage: đếm số bài 7 ngày gần nhất rồi nhập số", ask: "Fanpage hiện ai quản lý, mỗi tuần đăng mấy bài?" },
  "IG-FREQ": { check: "Mở Instagram: đếm số bài 7 ngày gần nhất rồi nhập số" },
  "FB-ADS": { check: "Bấm \"Mở Thư viện quảng cáo Meta\": có quảng cáo đang chạy thì chọn Mạnh, không có thì chọn Yếu", ask: "Anh/chị có đang chạy quảng cáo Facebook không, mỗi tháng khoảng bao nhiêu?" },
  "IG-ADS": { check: "Bấm \"Mở Thư viện quảng cáo Meta\", lọc nền tảng Instagram" },
  "FB-STATUS": { check: "Mở Fanpage: bỏ trống / mới tạo / chăm cơ bản / chăm đều", ask: "Fanpage có người chăm thường xuyên không?" },
  "FB-CONTENT": { check: "Mở Fanpage, xem 9 bài gần nhất: màu, bố cục, logo có đồng bộ không, ảnh có đẹp không" },
  "IG-CONTENT": { check: "Mở Instagram, xem lưới 9 bài gần nhất: có đồng bộ, thẩm mỹ không" },
  "MAP-COMPETE": { check: "So số review của khách với các quán cùng loại gần nhất trên Maps", ask: "Quanh đây anh/chị thấy đối thủ nào mạnh nhất?" },
  "OTA-REV": { check: "Tìm khách trên Booking.com / Agoda rồi nhập số review", ask: "Ngoài Google Maps, khách đặt phòng qua kênh nào nhiều nhất?" },
  AREA: { check: "Xem địa chỉ và review: phố Tây, thành phố du lịch hay khu dân cư", ask: "Khách của quán chủ yếu là khách nước ngoài, khách du lịch trong nước hay người dân quanh đây?" },
  "MAP-LANG": { ask: "Khách nước ngoài thường đến từ nước nào?" },
};

/** Thông tin kinh doanh chỉ có cách hỏi khách: thiếu mục nào thì nhắc sales hỏi. */
export function missingBusinessQuestions(client: Pick<Client, "business">): { field: string; label: string; ask: string }[] {
  const b = client.business ?? {};
  const out: { field: string; label: string; ask: string }[] = [];
  if (!b.goals?.trim()) out.push({ field: "goals", label: "Mục tiêu kinh doanh", ask: "3–6 tháng tới anh/chị muốn tăng điều gì nhất: khách mới, khách nước ngoài, đơn đặt trước hay nhận diện thương hiệu?" });
  if (!b.budget) out.push({ field: "budget", label: "Ngân sách marketing", ask: "Mỗi tháng anh/chị dự chi khoảng bao nhiêu cho marketing online?" });
  if (!b.decisionMaker?.trim()) out.push({ field: "decisionMaker", label: "Người quyết định", ask: "Ngoài anh/chị, ai sẽ cùng quyết định triển khai?" });
  if (!b.timeline?.trim()) out.push({ field: "timeline", label: "Thời hạn", ask: "Anh/chị muốn bắt đầu từ khi nào, có dịp cao điểm nào sắp tới không?" });
  return out;
}

export function askText(code: string, how?: string): string {
  const a = ASKS[code];
  if (!a) return how ? `Kiểm tra: ${how}` : "";
  return [a.check && `Tự xem: ${a.check}`, a.ask && `Hỏi khách: "${a.ask}"`].filter(Boolean).join(" · ");
}
