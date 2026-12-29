# BRANDO Sales Assistant

Web app nội bộ cho đội sales BRANDO, đi theo 5 bước trên cùng một màn hình: Link thương hiệu → Kết quả Research → Nhận định và mục tiêu → Giải pháp cho sale → Báo giá và theo dõi khách. Có trợ lý hỏi đáp ở từng bước. Nhiều sales cùng thao tác trên một hồ sơ theo thời gian thực.

Phần research do Claude trên PC công ty làm: app xếp yêu cầu vào Hàng chờ, Claude mở trang `/runner` lấy việc và nộp kết quả, sale kiểm đúng thương hiệu rồi mới dùng.

## Chạy thử trên máy (không cần tài khoản Google Cloud)

Yêu cầu: Node.js ≥ 20.9, Java ≥ 11 (cho Firebase Emulator).

```bash
npm install
cp .env.example .env.local      # mặc định: emulator + GOOGLE_MODE=mock
npm run emulators               # cửa sổ 1: Auth + Firestore emulator (UI: http://localhost:4000)
npm run dev                     # cửa sổ 2: http://localhost:3000
```

1. Mở `/login`, dùng khung **Đăng nhập thử** với `admin@brando.vn` (đặt `ADMIN_EMAILS=admin@brando.vn` trong `.env.local` trước lần đăng nhập đầu).
2. Bảng giá / quy tắc / ngành / số liệu tự được nạp ở lần đăng nhập đầu khi dữ liệu còn trống. Sau khi sửa Sheet, admin vào **Quản trị → Đồng bộ lại**.
3. Đăng nhập thêm `sales1@brando.vn`, `ai.do@gmail.com`… ở cửa sổ ẩn danh để thử cộng tác. Tài khoản mới hiện màn hình **Chờ duyệt** cho tới khi admin bấm **Duyệt** ở `/admin`.

Ở chế độ `GOOGLE_MODE=mock` (chỉ khi phát triển/test — bản build production luôn chạy live trừ khi đặt `ALLOW_MOCK_DATA=true`): dữ liệu Sheets lấy từ `src/server/fixtures/sheets.ts`, Places/Gemini trả dữ liệu giả lập, "PDF" chỉ được ghi vào `_mock/drive/files` (xem tại `/mock-drive/...`).

## Kiểm thử

| Lệnh | Nội dung |
|---|---|
| `npm test` | Unit test (Vitest): tính tiền, bộ lọc số liệu, gợi ý gói, lọc chế độ trình bày |
| `npm run test:rules` | Firestore Security Rules trên emulator |
| `npm run test:e2e` | Tiêu chí nghiệm thu và một lượt đi hết 5 bước (Playwright, tự bật emulator) |
| `npm run typecheck` / `npm run lint` | Kiểm tra kiểu / lint |

Chạy một test: `npx vitest run tests/unit -t "tính tiền"` hoặc `npm run test:e2e -- -g "present"`.

## Triển khai thật

1. **Firebase project**: bật Authentication (provider Google), Cloud Firestore. Deploy rules + index: `npx firebase deploy --only firestore --project <id>`.
2. **Đăng nhập & duyệt tài khoản**: mọi email Google đã xác minh đều đăng nhập được; tài khoản mới có `approved: false` và chỉ thấy màn hình Chờ duyệt cho tới khi admin hoặc trưởng nhóm duyệt ở `/admin` (admin và trưởng nhóm nhận email báo qua collection `mail`). Trưởng nhóm chỉ thấy và duyệt/từ chối tài khoản chờ duyệt cùng team dịch vụ (hoặc chưa chọn team); người được trưởng nhóm duyệt vào nhóm (`teamId`) của trưởng nhóm. Tạo hồ sơ khách trùng tên (bỏ dấu, hoa thường) hoặc trùng link Google Maps thì app cảnh báo, sales xác nhận mới tạo. Email trong `ADMIN_EMAILS` được duyệt sẵn. User cũ không có field `approved` được coi là đã duyệt. Server (`requireUser`) và `firestore.rules` đều kiểm tra.
3. **Service account** (Google Cloud): bật Sheets API, Docs API, Drive API. Tạo key JSON → `GOOGLE_SERVICE_ACCOUNT_JSON` (có thể base64). Chia sẻ 4 Google Sheets cho email service account (quyền Xem).
4. **Drive**: tạo thư mục gốc trong một **Shared Drive** và thêm service account làm thành viên (service account không có dung lượng Drive riêng) → `ROOT_FOLDER_ID`. Hoặc dùng `GOOGLE_IMPERSONATE_USER` nếu đã cấu hình domain-wide delegation.
5. **Báo giá PDF / Excel**: app tự dựng theo nhận diện BRANDO (navy + cam, font Be Vietnam Pro trong `assets/fonts`, giấy phép SIL OFL). Sales bấm **Tải PDF** / **Tải Excel** để gửi khách, hoặc **Lưu PDF vào Drive** (lưu vào `ROOT_FOLDER_ID/<tên khách>/`). Không còn dùng mẫu Google Docs (`TEMPLATE_DOC_ID`).
6. **Places API (New)** → `PLACES_API_KEY`; **Gemini** → `GEMINI_API_KEY` (tạo tại https://aistudio.google.com/apikey). `GEMINI_MODEL` (nhận định) và `GEMINI_SEARCH_MODEL` (tra Google/Maps) để trống thì app tự thử lần lượt `gemini-3.5-flash-lite` → `gemini-3.1-flash-lite` → `gemini-2.5-flash` (khoá tạo mới không còn dùng được 2.5 Flash). **Tra Google / đọc Google Maps bằng Gemini cần khoá ở gói trả phí** (bật Billing trong AI Studio): 5.000 lượt/tháng miễn phí cho Gemini 3 trở lên, sau đó 14 USD/1.000 lượt; gói miễn phí chỉ dùng được phần nhận định. Thiếu khoá hoặc chưa bật thanh toán thì phần tra Google báo lỗi, các phần khác vẫn chạy. Chưa có `PLACES_API_KEY` thì app nhờ Gemini đọc Google Maps: số liệu do AI đọc lại có thể lệch, không đếm được số ảnh; muốn số liệu chính xác thì thêm khoá Places. **Serper.dev** (`SERPER_API_KEY`, đăng ký tại https://serper.dev, 2.500 lượt miễn phí, không cần thẻ): nếu có khoá thì app dùng Serper để tra Google (Gemini gói miễn phí chỉ tóm tắt) và đọc Google Maps khi chưa có khoá Places; thứ tự cho Maps: Places → Serper → Gemini. **Outscraper** (`OUTSCRAPER_API_KEY`, tạo token tại https://app.outscraper.com/profile, miễn phí 500 review/tháng): mỗi lần Thu thập đọc 20 review mới nhất + xác minh, phân bố sao, bài viết chủ sở hữu, menu, link đặt chỗ cho các tiêu chí `MAP-VERIFIED`, `MAP-LOW`, `MAP-REPLY`, `MAP-POST`, `MAP-MENU`, `MAP-BOOK`, `MAP-LANG`. App đếm lượt theo tháng (trang Quản trị, thẻ "Dịch vụ tính phí"), email admin khi theo tốc độ dùng chỉ còn ~7 ngày và ~3 ngày, hết lượt thì tự dừng gọi; `OUTSCRAPER_ALLOW_PAID=true` mới cho dùng vượt lượt (mất phí). Có `PLACES_API_KEY` + `GEMINI_API_KEY` thì Gemini phân loại 6 ảnh Maps cho `MAP-PHOTO`; có `SERPER_API_KEY` thì app tìm thêm gợi ý Tripadvisor / Booking / Agoda (2 lượt Serper). **PageSpeed** (`PAGESPEED_API_KEY`, bật "PageSpeed Insights API" trong Google Cloud, miễn phí 25.000 lượt/ngày): mỗi lần Thu thập đo tốc độ website trên điện thoại và máy tính, điền vào tiêu chí `WEB-MOBILE` / `WEB-DESKTOP` nếu tab Tiêu chí có các mã này (ô ngưỡng để trống thì dùng ngưỡng Google: ≥ 90 Mạnh, 50–89 Trung bình, < 50 Yếu). **DataForSEO** (mặc định tắt, đặt `DATAFORSEO_ENABLED=true` mới chạy; bình thường số SEO lấy qua kết nối Ahrefs, Semrush gắn vào tài khoản Claude trên PC; `DATAFORSEO_LOGIN` + `DATAFORSEO_PASSWORD`, lấy ở https://app.dataforseo.com/api-access; tặng 1 USD dùng thử, nạp tối thiểu 50 USD): sales Team X bấm Thu thập với khách có website thì app tra domain qua 2 lượt — DataForSEO Labs (traffic tự nhiên ước tính tại Việt Nam, số từ khóa, khoảng 0,012 USD) và Backlinks summary (điểm uy tín 0–100, backlink, domain trỏ về, điểm spam, khoảng 0,02 USD) — rồi điền `SEO-DR`, `SEO-AS`, `SEO-TRAFFIC`, `SEO-BACKLINK` và tính `SEO-BL-RATIO`. Phần backlink cần bật Backlinks API (cam kết 100 USD/tháng, tiền vào số dư dùng cho mọi API); chưa bật thì chỉ tự điền traffic, mục còn lại sales nhập tay. Điểm uy tín của DataForSEO không trùng số DR Ahrefs / AS Semrush; sales có số Ahrefs / Semrush thì nhập đè. Số đo và giá trị sales nhập ở Bộ chuẩn ghi đè phán đoán của AI trong bảng chấm điểm (Mạnh/Trung bình → Đạt, Yếu → Chưa đạt); mục "Không rõ" tính là chưa đạt khi tính điểm.
7. **Email** (@nhắc tên, mời hỗ trợ, tài khoản mới chờ duyệt): cài Firebase Extension *Trigger Email from Firestore* trỏ vào collection `mail`.
8. **Hosting**: Firebase App Hosting (hoặc Cloud Run). Đặt các biến trong `.env.example` làm secrets/env; `GOOGLE_MODE=live`, `NEXT_PUBLIC_USE_EMULATORS=false`, bỏ `FIRESTORE_EMULATOR_HOST` / `FIREBASE_AUTH_EMULATOR_HOST`.

## Claude trên PC công ty

1. PC mở sẵn Claude Desktop và Chrome có Claude in Chrome. Chrome đăng nhập app bằng tài khoản người chạy (admin bật ở trang Quản trị) hoặc admin.
2. Bật cài đặt giữ máy luôn thức trong Claude Desktop.
3. Mở **Claude trên PC** trong app, bấm **Sao chép lệnh cài đặt**, dán vào Claude Desktop. Lệnh tạo lịch 5 phút một lần; làm xong một yêu cầu thì 1 phút sau xem tiếp, hết việc thì chờ lượt 5 phút sau.
4. Chạy thử một lượt và cho phép luôn ở các câu hỏi quyền.

Mỗi khách được quét bằng nhiều sub agent, app tự giao việc:

1. **Tìm kênh**: từ link hoặc thông tin sale đưa, tìm mọi kênh của thương hiệu.
2. **Mỗi nền tảng một agent** (Google Maps, website, Facebook, Instagram, TikTok, Booking và Agoda, Google và báo chí, Ahrefs và Semrush): dùng skill riêng, chỉ đọc tiêu chí của nền tảng đó. Chỉ chạy nền tảng có tiêu chí trong Bộ chuẩn của team; thêm tiêu chí vào sheet là agent đó tự chạy. Không thấy kênh thì bỏ qua và ghi lý do.
3. **Tổng hợp**: viết nhận định và 3 vấn đề từ các số đã đọc, rồi app gộp thành kết quả ở Bước 2.

Website, Google Maps, Google và báo chí, Booking và Agoda, Ahrefs và Semrush chạy cùng lúc. Facebook, Instagram, TikTok chạy lần lượt trong lúc nhóm kia vẫn chạy, để giảm rủi ro cho tài khoản. Các agent tranh nhau Chrome thì admin tắt **Chạy nhiều agent cùng lúc** ở trang Claude trên PC, không phải cài lại lệnh.

Một agent hỏng thì các agent khác vẫn chạy. Nền tảng chặn thì app tự tạm ngừng nền tảng đó và báo admin. Đổi lệnh cài đặt thì phải dán lại vào Claude Desktop.

Quá 15 phút không thấy Claude xem Hàng chờ thì app báo cho cả đội. Yêu cầu quá 2 giờ không có tiến triển được đóng là "Không quét được". Admin tạm dừng ở cùng trang. Khi PC dừng, người chạy vẫn làm tay ở **Hàng chờ**. Muốn đổi sang cách chạy khác (Claude API, gói khác), chỉ cần thay bên gọi `POST /api/runner/check` và `POST /api/scan-queue/[rid]/agent`, 5 bước không phải sửa.

## Định dạng Google Sheets

| Sheet | Cột (hàng 1) |
|---|---|
| Bảng giá (`PRICE_SHEET_ID`, tab theo `PRICE_SHEET_GID`) | `code, name, group, description, unit, price, effective_from` |
| Quy tắc (`RULES_SHEET_ID`, tab đầu) | `industry, problem_code, service_codes` — `industry` = `*` cho mọi ngành; `service_codes` phân cách bằng dấu phẩy |
| Ngành (`INDUSTRY_SHEET_ID`, **mỗi tab một ngành**, tên tab = tên ngành) | `item_code, label, how_to_check, weight` |
| Số liệu (`STATS_SHEET_ID`, tab đầu) | `industry, stat_text, value, source_name, source_url, year` |
| Gói chuẩn (`STANDARD_SHEET_ID`, mặc định = `PRICE_SHEET_ID`, tab **Gói**) | Bảng tóm tắt có cột `Mã gói … Gửi báo giá` và bảng chi tiết `Mã gói, Case, Mức, Mã DV, Dịch vụ, Số lượng, …, Ghi chú`. Tổng tiền tính lại từ bảng giá; "Tự gửi được" lấy từ cột Gửi báo giá |
| Tiêu chí (cùng sheet, tab **Tiêu chí**) | `Mã, Kênh, Chỉ số, Cách lấy dữ liệu tự động, Yếu, Trung bình, Mạnh, Ghi chú`. Ngưỡng viết dạng `< 100`, `100 - 500`, `> 1.000`, `Top 10` (nhiều khoảng cách nhau bằng `;`). Ghi chú `Phân loại: a, b, c` tạo danh sách chọn |
| Case (cùng sheet, tab **Case**) | `Mã case, Ngành tham chiếu, Điều kiện nhận diện, Nhóm dịch vụ, Mục tiêu tư vấn` |

Cột tuỳ chọn: **Mục tiêu** ở tab Tiêu chí (`Nhận diện`, `Chuyển đổi`, `SEO`, `Thương hiệu`, `Cả hai`) để đổi tiêu chí nào phục vụ mục tiêu nào; **Nguyên nhân** ở tab Case để app soạn sẵn phần Nguyên nhân ở Bước 4. Tab **Câu hỏi nhu cầu** / **X - Câu hỏi nhu cầu** là câu hỏi sale hỏi khách ở Bước 3.

Case gợi ý: đọc cột Điều kiện nhận diện (`MÃ = chữ`, `MÃ < N`, `MÃ a - b`, `điểm sao a - b`, `điểm sao khoảng x`, `Như A2, …`); phần không đọc được hiện ra để sales tự kiểm. Chỉ tự chọn khi khớp ≥ 75% điều kiện kiểm được (tối thiểu 2) và không hoà.

Bảng giá: đơn giá `0` nghĩa là **giá linh hoạt** (báo giá riêng). Báo giá không cần duyệt: sales tạo xong là xuất PDF và gửi khách ngay; dòng giá linh hoạt hiện "Báo giá riêng" trong PDF để sales tự thoả thuận giá.
`RULES_SHEET_ID`, `INDUSTRY_SHEET_ID`, `STATS_SHEET_ID` chưa đặt thì lần đồng bộ bỏ qua phần đó và báo cảnh báo, các phần khác vẫn chạy.

## Giới hạn đã biết

- Places API trả tối đa 10 ảnh → "≥ 10" nghĩa là từ 10 ảnh trở lên.
- Fanpage, TikTok, Instagram, mã số thuế chỉ được **lưu làm tham chiếu**, không tự thu thập (không có API chính thức phù hợp; không scrape).
- Khoá mềm có thể bị chiếm sau khi xác nhận ("Vẫn sửa"); giá trị lưu sau cùng thắng ở cấp field.
- Kiểm thử PDF/Drive thật (tiêu chí 6) chỉ chạy được với `GOOGLE_MODE=live` và tài khoản thật; test tự động kiểm tra ở chế độ mock.
