// Dữ liệu mẫu dùng khi GOOGLE_MODE=mock (phát triển trên emulator, chạy test).
// Định dạng giống hệt các hàng đọc từ Google Sheets (hàng đầu là tiêu đề).

export const priceRows = [
  ["code", "name", "group", "description", "unit", "price", "effective_from"],
  ["GBP-OPT", "Tối ưu Google Business Profile", "Local SEO", "Chuẩn hoá thông tin, danh mục, ảnh, bài đăng GBP", "gói", "3.500.000", "2026-01-01"],
  ["REVIEW-MGMT", "Quản trị đánh giá", "Uy tín", "Quy trình xin và phản hồi đánh giá trong 1 tháng", "tháng", "4.000.000", "2026-01-01"],
  ["FB-CONTENT", "Nội dung fanpage", "Social", "12 bài/tháng kèm thiết kế", "tháng", "8.000.000", "2026-01-01"],
  ["ADS-META", "Quảng cáo Meta", "Quảng cáo", "Quản lý chiến dịch Facebook/Instagram (chưa gồm ngân sách)", "tháng", "6.000.000", "2026-01-01"],
  ["ADS-GG", "Quảng cáo Google", "Quảng cáo", "Quản lý chiến dịch Google Ads (chưa gồm ngân sách)", "tháng", "6.500.000", "2026-01-01"],
  ["WEB-LP", "Landing page", "Website", "Landing page chuyển đổi, tối ưu di động", "trang", "12.000.000", "2026-01-01"],
  ["VIDEO-SHORT", "Video ngắn", "Nội dung", "Video dọc 30–60 giây cho TikTok/Reels", "video", "2.500.000", "2026-01-01"],
  ["KOC-VN", "KOC nội địa", "KOC", "Báo giá theo từng KOC", "người", "0", "2026-01-01"],
  ["BRAND-ID", "Bộ nhận diện thương hiệu", "Thương hiệu", "Logo, màu sắc, font, hướng dẫn sử dụng", "bộ", "25.000.000", "2026-01-01"],
];

export const ruleRows = [
  ["industry", "problem_code", "service_codes"],
  ["*", "LOW_VISIBILITY", "GBP-OPT, ADS-GG"],
  ["*", "FEW_REVIEWS", "REVIEW-MGMT, GBP-OPT"],
  ["*", "WEAK_SOCIAL", "FB-CONTENT, VIDEO-SHORT"],
  ["*", "NO_WEBSITE", "WEB-LP"],
  ["*", "LOW_CONVERSION", "WEB-LP, ADS-META"],
  ["*", "WEAK_BRAND", "BRAND-ID, FB-CONTENT"],
  ["F&B", "WEAK_SOCIAL", "VIDEO-SHORT, FB-CONTENT, ADS-META"],
  ["Nha khoa / Y tế", "FEW_REVIEWS", "REVIEW-MGMT, GBP-OPT, VIDEO-SHORT"],
];

const checklistHeader = ["item_code", "label", "how_to_check", "weight"];
export const industryTabs: Record<string, (string | number)[][]> = {
  "F&B": [
    checklistHeader,
    ["GBP_COMPLETE", "Hồ sơ Google đầy đủ", "Có giờ mở cửa, điện thoại, website, mô tả", 3],
    ["GBP_PHOTOS", "Ảnh món ăn / không gian", "Hồ sơ Google có nhiều ảnh", 2],
    ["REVIEWS", "Đánh giá tốt và nhiều", "Điểm sao cao, nhiều đánh giá gần đây", 3],
    ["MENU_ONLINE", "Có menu online", "Website hoặc fanpage có menu", 2],
    ["SOCIAL_ACTIVE", "Mạng xã hội hoạt động", "Có fanpage/TikTok/Instagram", 2],
  ],
  "Nha khoa / Y tế": [
    checklistHeader,
    ["GBP_COMPLETE", "Hồ sơ Google đầy đủ", "Có giờ mở cửa, điện thoại, website, mô tả", 3],
    ["REVIEWS", "Đánh giá tốt và nhiều", "Điểm sao cao, nhiều đánh giá", 3],
    ["WEBSITE", "Có website giới thiệu bác sĩ, dịch vụ", "Website hoạt động", 2],
    ["BOOKING", "Đặt lịch online", "Có nút đặt lịch/gọi trên Google", 2],
  ],
  "Giáo dục": [
    checklistHeader,
    ["GBP_COMPLETE", "Hồ sơ Google đầy đủ", "Có giờ, điện thoại, website", 2],
    ["WEBSITE", "Website có chương trình học", "Website hoạt động", 3],
    ["REVIEWS", "Đánh giá phụ huynh/học viên", "Điểm sao, số đánh giá", 2],
    ["SOCIAL_ACTIVE", "Mạng xã hội hoạt động", "Có fanpage/TikTok", 2],
  ],
};

export const statRows = [
  ["industry", "stat_text", "value", "source_name", "source_url", "year"],
  ["*", "Phần lớn người tiêu dùng đọc đánh giá trực tuyến trước khi chọn doanh nghiệp địa phương", "87%", "[Nguồn mẫu – thay bằng nguồn thật]", "https://example.com/nguon-mau-1", "2025"],
  ["F&B", "Thực khách xem ảnh món ăn trên Google Maps trước khi đến quán", "70%", "[Nguồn mẫu – thay bằng nguồn thật]", "https://example.com/nguon-mau-2", "2025"],
  ["Nha khoa / Y tế", "Bệnh nhân tìm phòng khám qua tìm kiếm trực tuyến", "77%", "[Nguồn mẫu – thay bằng nguồn thật]", "https://example.com/nguon-mau-3", "2024"],
];

// Bộ chuẩn (mock): tab "Case" và tab "Gói", cùng bố cục như sheet thật (bảng tóm tắt + bảng chi tiết).
export const caseRows = [
  ["Mã case", "Ngành tham chiếu", "Điều kiện nhận diện (theo tab Tiêu chí)", "Nhóm dịch vụ", "Mục tiêu tư vấn", "Dịch vụ chính (mã trong Bảng giá)"],
  ["M1", "Quán ăn local", "AREA = khu dân cư local; MAP-REV < 100; điểm sao 3.7 - 4.5; MAP-POST = chưa đăng", "Nhận biết", "Có thêm khách cho cơ sở", "GBP-OPT, REVIEW-MGMT"],
  ["M2", "Nhà hàng thành phố du lịch", "AREA = thành phố du lịch; MAP-REV 100 - 500; MAP-BOOK = chưa có", "Chuyển đổi", "Thu hút khách du lịch", "GBP-OPT, ADS-GG"],
];

export const packageRows = [
  ["Mức ngân sách", "Trần ngân sách (VNĐ)"],
  ["Tiết kiệm", 7000000],
  [],
  ["Mã gói", "Case", "Mức", "Tổng phần giá cố định (VNĐ)", "Số hạng mục giá linh hoạt", "Trần mức (VNĐ)", "So với trần", "Gửi báo giá"],
  ["M1-T", "M1", "Tiết kiệm", 7500000, 0, 7000000, "Vượt trần", "Tự gửi được"],
  ["M1-C", "M1", "Cơ bản", 15500000, 0, 10000000, "Vượt trần", "Chờ anh duyệt"],
  [],
  ["Mã gói", "Case", "Mức", "Mã DV", "Dịch vụ", "Số lượng", "Đơn giá (VNĐ)", "Thành tiền (VNĐ)", "Ghi chú"],
  ["M1-T", "M1", "Tiết kiệm", "GBP-OPT", "Tối ưu Google Business Profile", 1, 3500000, 3500000],
  ["M1-T", "M1", "Tiết kiệm", "REVIEW-MGMT", "Quản trị đánh giá", 1, 4000000, 4000000],
  ["M1-C", "M1", "Cơ bản", "GBP-OPT", "Tối ưu Google Business Profile", 1, 3500000, 3500000],
  ["M1-C", "M1", "Cơ bản", "REVIEW-MGMT", "Quản trị đánh giá", 1, 4000000, 4000000],
  ["M1-C", "M1", "Cơ bản", "FB-CONTENT", "Nội dung fanpage", 1, 8000000, 8000000, "1 tháng"],
];

// Bộ chuẩn (mock): tab "Tiêu chí" — một phần các tiêu chí thật, đủ để thử chấm điểm và nhận diện case.
export const criteriaRows = [
  ["Mã", "Kênh", "Chỉ số", "Cách lấy dữ liệu tự động", "Yếu", "Trung bình", "Mạnh", "Ghi chú", "Nguồn"],
  ["MAP-REV", "Google Maps", "Số review", "Google Places API", "< 100", "100 - 500 (trung bình); 500 - 1.000 (trung bình cao)", "> 1.000", "", ""],
  ["MAP-POST", "Google Maps", "Bài viết chủ sở hữu", "Dịch vụ lấy bài đăng Map", "< 1 bài/tháng", "Khoảng 1 bài/3 tuần (ổn)", "Đăng hàng ngày", "", ""],
  ["MAP-NAME", "Google Maps", "Tên Map vi phạm chính sách", "Places API + kiểm tra tự động", "Viết hoa toàn bộ hoặc nhồi từ khóa", "", "Không vi phạm", "", ""],
  ["MAP-BOOK", "Google Maps", "Nút đặt bàn / đặt lịch / đặt phòng", "Places API", "Chưa có", "", "Có", "", ""],
  ["TRIP-REV", "Tripadvisor", "Số review", "Tripadvisor Content API", "< 30", "30 - 50 (ổn)", "> 100", "Khoảng 51 - 100 chưa được xếp mức", ""],
  ["AREA", "Khu vực", "Khu vực kinh doanh và tệp khách local", "Địa chỉ trên Map + kiểm tra Facebook", "", "", "", "Phân loại: khu phố Tây, thành phố du lịch, khu dân cư local", ""],
];

// Bộ chuẩn Team X (mock): tab "X - Bảng giá", "X - Tiêu chí", "X - Case", "X - Gói" — bố cục như sheet thật,
// dữ liệu rút gọn. GBP-OPT dùng chung mã với bảng giá Agency (giữ giá Agency).
export const xPriceRows = [
  ["Mã DV", "Nền tảng", "Dịch vụ", "Phạm vi / điều kiện", "ĐVT", "Đơn giá (VNĐ, chưa VAT)", "Loại giá", "NCC", "Nguồn"],
  ["KW-50", "SEO", "Nghiên cứu bộ 50 từ khóa", "", "Bộ", "1.200.000", "Cố định", "Team X", ""],
  ["GP", "SEO", "Guest post phù hợp chủ đề", "", "Bài", "900.000", "Cố định", "", ""],
  ["PRESS-LOCAL", "Báo chí", "Báo tỉnh / linkdo", "", "Bài", "1.600.000", "Cố định", "", ""],
  ["GBP-OPT", "Google Maps", "Tối ưu Google Business Profile", "Dùng chung mã với Agency", "Gói", "7.777.000", "Cố định", "", ""],
];

export const xCriteriaRows = [
  ["Mã", "Kênh", "Chỉ số", "Cách lấy dữ liệu", "Yếu", "Trung bình", "Mạnh", "Ghi chú", "Nguồn", "Tính điểm", "Trọng số", "Ai nhập"],
  ["SEO-DR", "SEO", "Domain Rating (Ahrefs)", "Sales tra Ahrefs", "< 10", "10 - 30", "> 30", "", "", "", "2", "Sales"],
  ["SEO-TRAFFIC", "SEO", "Traffic tự nhiên / tháng", "Sales tra Ahrefs / Semrush", "< 1.000", "1.000 - 10.000", "> 10.000", "", "", "", "", "Sales"],
  ["ENTITY", "Entity", "Social entity đồng bộ NAP", "Sales kiểm tra", "Dưới 100", "", "Trên 100", "", "", "", "", "Sales"],
  ["MAP-REV", "Google Maps", "Số review", "Google Places API", "< 100", "100 - 500", "> 500", "Dùng chung với Agency", "", "Không", "", "Tự động"],
  ["WEB-POSTS", "Website", "Số bài viết trên website", "Đếm URL bài viết trong sitemap.xml", "< 100", "", "> 100", "", "", "", "", "Tự động"],
  ["PRESS-BIG", "Báo chí", "Số bài trên báo lớn (trung ương)", "Google News qua Serper", "0", "1 - 3", "> 3", "", "", "", "", "Gợi ý"],
];

export const xCaseRows = [
  ["Mã case", "Trường hợp", "Mức ngân sách", "Điều kiện nhận diện (theo tab X - Tiêu chí)", "Phù hợp khi", "Nhóm dịch vụ", "Hiện trạng", "Vấn đề", "Giải pháp", "Vì sao chọn giải pháp", "Kết quả kỳ vọng", "Hiệu quả dài hạn"],
  ["X1", "Chung cho case", "", "SEO-DR = Yếu; SEO-TRAFFIC = Yếu; WEB-POSTS = Yếu; ENTITY = Yếu", "Website mới hoặc yếu", "SEO", "Website mới, traffic thấp", "Google chưa đủ tín hiệu tin cậy", "", "Từ khóa + entity + GP tạo nền tín hiệu", "", ""],
  ["X1", "X1-T", "Tiết kiệm", "", "Khách muốn thử SEO", "", "", "", "50 từ khóa + 3 GP + 1 báo tỉnh", "", "Tên thương hiệu ra trang 1", "Nâng mức khi có ngân sách"],
  ["X1", "X1-C", "Cơ bản", "", "Ngân sách thấp", "", "", "", "50 từ khóa + 5 GP + 1 báo tỉnh", "", "Từ khóa ngách có thứ hạng", "Bổ sung content theo quý"],
];

export const xPackageRows = [
  ["Mức ngân sách", "Trần ngân sách (VNĐ)"],
  ["Tiết kiệm", 7000000],
  [],
  ["Mã gói", "Case", "Mức", "Tổng phần giá cố định (VNĐ)", "Số hạng mục giá linh hoạt", "Trần mức (VNĐ)", "So với trần", "Gửi báo giá"],
  ["X1-T", "X1", "Tiết kiệm", 5500000, 0, 7000000, "Trong trần", "Tự gửi được"],
  ["X1-C", "X1", "Cơ bản", 7300000, 0, 10000000, "Trong trần", "Tự gửi được"],
  [],
  ["Mã gói", "Case", "Mức", "Mã DV", "Dịch vụ", "Số lượng", "Đơn giá (VNĐ)", "Thành tiền (VNĐ)", "Ghi chú"],
  ["X1-T", "X1", "Tiết kiệm", "KW-50", "Nghiên cứu bộ 50 từ khóa", 1, 1200000, 1200000],
  ["X1-T", "X1", "Tiết kiệm", "GP", "Guest post phù hợp chủ đề", 3, 900000, 2700000],
  ["X1-T", "X1", "Tiết kiệm", "PRESS-LOCAL", "Báo tỉnh / linkdo", 1, 1600000, 1600000],
  ["X1-C", "X1", "Cơ bản", "KW-50", "Nghiên cứu bộ 50 từ khóa", 1, 1200000, 1200000],
  ["X1-C", "X1", "Cơ bản", "GP", "Guest post phù hợp chủ đề", 5, 900000, 4500000],
  ["X1-C", "X1", "Cơ bản", "PRESS-LOCAL", "Báo tỉnh / linkdo", 1, 1600000, 1600000],
];

export const questionRows = [
  ["#", "Câu hỏi cho khách", "Kiểu trả lời", "Dùng để"],
  ["1", "Mục tiêu 1-3 tháng tới của anh/chị là gì?", "Chọn: Thêm khách local / Thêm khách du lịch / Tăng đặt bàn", "Mục tiêu ngắn hạn"],
  ["4", "Ngân sách marketing dự kiến mỗi tháng?", "Chọn: Dưới 7 triệu / 7-10 / 10-20", "Chọn mức gói"],
  ["8", "Khó khăn lớn nhất hiện tại?", "Tự do", "Phần Vấn đề trong bài tư vấn"],
];

export const xQuestionRows = [
  ["#", "Câu hỏi cho khách", "Kiểu trả lời", "Dùng để"],
  ["7", "Từ khóa anh/chị muốn khách tìm thấy mình là gì?", "Tự do, 3 - 5 từ khóa", "Nghiên cứu từ khóa"],
];
