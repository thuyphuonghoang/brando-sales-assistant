// Tiêu chí nghiệm thu (SPEC mục 9). Chạy: npm run test:e2e
import { expect, test } from "@playwright/test";
import { FieldValue } from "firebase-admin/firestore";
import { formatVnd } from "@/lib/pricing";
import { allowedNumberSet, findDisallowedNumbers } from "@/lib/stats-guard";
import type { AssessmentDoc, PriceItem, Quote, StatItem } from "@/lib/types";
import { priceRows } from "@/server/fixtures/sheets";
import { createClient, db, login, newUserPage, researchAndAssess, submitLogin, syncAsAdmin, uidOf, unique } from "./helpers";

test.describe.configure({ mode: "serial" });

test.beforeAll(async ({ browser }) => {
  await db.collection("_mock").doc("sheets").delete();
  await syncAsAdmin(browser);
});

test("1. Hai người sửa 2 section khác nhau → cùng thấy thay đổi < 3 giây, không mất dữ liệu", async ({ browser }) => {
  const a = await newUserPage(browser, "sales1@brando.vn", "Sales Một");
  const b = await newUserPage(browser, "sales2@brando.vn", "Sales Hai");
  const id = await createClient(a, unique("Cộng tác"));
  const invite = await a.request.patch(`/api/clients/${id}/members`, { data: { collaboratorIds: [await uidOf("sales2@brando.vn")] } });
  expect(invite.ok()).toBeTruthy();

  await Promise.all([a.goto(`/clients/${id}/details`), b.goto(`/clients/${id}/details`)]);
  await expect(a.getByTestId("presence").locator("[data-slot=avatar]")).toHaveCount(2);

  const fA = '[data-field="sections.company_info.description"]';
  const fB = '[data-field="sections.online_presence.website_notes"]';
  const textA = "Chuỗi cà phê, khách văn phòng";
  const textB = "Website chậm trên điện thoại";
  await a.locator(fA).fill(textA);
  await b.locator(fB).fill(textB);
  // B thấy A đang sửa (khoá mềm)
  await expect(b.locator(`[data-section="company_info"]`).getByTestId("lock-indicator")).toContainText("Sales Một đang sửa");
  await Promise.all([a.locator(fA).blur(), b.locator(fB).blur()]);

  const t0 = Date.now();
  await Promise.all([
    expect(b.locator(fA)).toHaveValue(textA, { timeout: 3_000 }),
    expect(a.locator(fB)).toHaveValue(textB, { timeout: 3_000 }),
  ]);
  expect(Date.now() - t0).toBeLessThan(3_000);

  const saved = (await db.collection("clients").doc(id).get()).data()!;
  expect(saved.sections.company_info.description).toBe(textA);
  expect(saved.sections.online_presence.website_notes).toBe(textB);
  await expect(a.getByTestId("activity-log")).toContainText("Sales Hai");
});

test("2. Email bất kỳ đăng nhập được nhưng phải chờ admin duyệt (client + server + Security Rules)", async ({ browser, page, request }) => {
  const email = `nguoila${Date.now().toString(36)}@gmail.com`;
  await submitLogin(page, email, "Người Lạ");
  await expect(page.getByTestId("pending-approval")).toBeVisible();
  await expect(page.getByTestId("current-user")).toHaveCount(0);
  // Tài khoản mới chọn team ngay trên màn chờ duyệt.
  await page.getByTestId("choose-team-x").click();
  await expect(page.getByTestId("pending-team")).toContainText("Team X");

  // Server: session hợp lệ nhưng API nghiệp vụ bị chặn khi chưa duyệt
  const blocked = await page.request.post("/api/clients", {
    data: { name: "Thử", industry: "F&B", inputs: { mapsUrl: "https://maps.google.com/?q=x" } },
  });
  expect(blocked.status()).toBe(403);

  // Security Rules: token của tài khoản chờ duyệt không đọc được catalog
  const fake = JSON.stringify({ sub: `pending-${email}`, email, email_verified: true });
  const idp = await request.post(
    "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-key",
    {
      data: {
        postBody: `id_token=${encodeURIComponent(fake)}&providerId=google.com`,
        requestUri: "http://localhost",
        returnSecureToken: true,
      },
    },
  );
  const { idToken } = (await idp.json()) as { idToken: string };
  expect(idToken).toBeTruthy();
  const fs = await request.get(
    "http://127.0.0.1:8080/v1/projects/demo-brando/databases/(default)/documents/catalog/prices",
    { headers: { Authorization: `Bearer ${idToken}` } },
  );
  expect(fs.status()).toBe(403);

  // Admin duyệt trên trang Quản trị → người dùng tự vào được app
  const admin = await newUserPage(browser, "admin@brando.vn", "Quản Trị");
  await admin.goto("/admin");
  const row = admin.getByTestId("pending-user").filter({ hasText: email });
  await expect(row).toContainText("Team X");
  await row.getByRole("button", { name: "Duyệt" }).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByTestId("current-user")).toHaveText("Người Lạ", { timeout: 20_000 });
  await admin.context().close();
});

test.describe("Research → Nhận định", () => {
  let id: string;
  test("3. Research 1 doanh nghiệp → có bảng chấm điểm theo ngành + 3 đối thủ", async ({ page }) => {
    await login(page, "sales1@brando.vn", "Sales Một");
    id = await createClient(page, unique("Quán Phở Mẫu"));
    await db.collection("clients").doc(id).update({ "inputs.website": "quanphomau.vn" });
    await page.goto(`/clients/${id}/details`);
    await page.getByTestId("run-research").click();
    await expect(page.getByTestId("competitor-row").first()).toBeVisible({ timeout: 20_000 });
    expect(await page.getByTestId("competitor-row").count()).toBeGreaterThanOrEqual(3);
    // Khám website tự động (mock): thẻ kết quả hiện ra với điểm mobile.
    await expect(page.getByTestId("website-audit")).toContainText("48");

    // Đổi ngành ngay trên hồ sơ (đi qua server, ghi activity) rồi đổi lại.
    await page.getByTestId("client-industry").selectOption("Giáo dục");
    await expect.poll(async () => (await db.collection("clients").doc(id).get()).get("industry")).toBe("Giáo dục");
    await page.getByTestId("client-industry").selectOption("F&B");
    await expect.poll(async () => (await db.collection("clients").doc(id).get()).get("industry")).toBe("F&B");

    // Chấm theo Bộ chuẩn: MAP-REV tự đo (mock 12 review → Yếu), sales chọn khu vực → case gợi ý M1.
    await expect(page.getByTestId("level-MAP-REV")).toHaveText("Yếu");
    await page.getByLabel("Chọn Khu vực kinh doanh và tệp khách local").selectOption("khu dân cư local");
    await expect(page.getByTestId("case-suggestion")).toContainText("M1");

    await page.getByRole("tab", { name: "Nhận định" }).click();
    await page.getByTestId("run-assessment").click();
    const rows = page.getByTestId("scorecard").locator("tbody tr");
    await expect(rows.first()).toBeVisible({ timeout: 30_000 });
    const industries = (await db.collection("catalog").doc("industries").get()).get("items") as { name: string; checklist: unknown[] }[];
    expect(await rows.count()).toBe(industries.find((i) => i.name === "F&B")!.checklist.length);
    await expect(page.getByTestId("problem")).toHaveCount(3);

    // Sửa nhanh một dòng ngay trên bảng: lưu thành bản sales sửa, điểm tính lại.
    const first = rows.first().locator("select");
    await first.selectOption("Chưa đạt");
    await expect
      .poll(async () => ((await db.collection("clients").doc(id).collection("assessment").doc("current").get()).data() as AssessmentDoc).edited?.scorecard[0].result)
      .toBe("Chưa đạt");
    await expect(page.getByTestId("score")).toBeVisible();
  });

  test("4. Không có số liệu nào ngoài STATS_SHEET trong nhận định", async ({ page }) => {
    await login(page, "sales1@brando.vn", "Sales Một");
    const stats = (await db.collection("catalog").doc("stats").get()).get("items") as StatItem[];
    const allowed = allowedNumberSet(stats);
    const a = ((await db.collection("clients").doc(id).collection("assessment").doc("current").get()).data() as AssessmentDoc).ai;
    // Căn cứ của bảng chấm điểm được phép chứa số đo thật (số review, điểm PageSpeed) — là ghi chú nội bộ,
    // /present chỉ hiện tên tiêu chí + kết quả. Mọi đoạn văn còn lại chỉ được dùng số trong thư viện.
    const texts = [
      a.competitorComparison,
      a.funnelReason,
      ...a.problems.flatMap((p) => [p.title, p.detail]),
      ...a.opportunities,
      ...Object.values(a.pitch4T),
      ...a.objections.flatMap((o) => [o.objection, o.response]),
    ];
    for (const t of texts) expect(findDisallowedNumbers(t, allowed), t).toEqual([]);
    // Bản mock cố tình chèn "300%" — phải bị loại.
    expect(a.removedSentences).toBeGreaterThan(0);
    for (const s of a.stats) expect(stats.some((x) => x.id === s.statId)).toBe(true);

    await page.goto(`/clients/${id}/details?tab=assessment`);
    await expect(page.getByTestId("assessment")).toBeVisible();
    await expect(page.getByTestId("assessment")).not.toContainText("300%");
  });
});

test.describe("Báo giá", () => {
  let id: string;
  let clientName: string;
  let q1: Quote;

  test.afterAll(async ({ browser }) => {
    await db.collection("_mock").doc("sheets").delete();
    await syncAsAdmin(browser);
  });

  test("5. Giá báo giá khớp 100% bảng giá lúc tạo; sửa Sheet sau đó không đổi báo giá cũ", async ({ page, browser }) => {
    await login(page, "sales1@brando.vn", "Sales Một");
    clientName = unique("Nha Khoa Mẫu");
    id = await createClient(page, clientName, "F&B");
    await researchAndAssess(page, id);

    await page.goto(`/clients/${id}/details?tab=services`);
    await page.getByTestId("package-Khuyến nghị").getByRole("button", { name: "Chọn & tuỳ chỉnh" }).click();
    await page.getByTestId("use-selection").click();
    await page.getByTestId("create-quote").click();
    await expect(page.getByTestId("quote-card")).toHaveCount(1, { timeout: 15_000 });

    const priceDoc = async () => new Map(((await db.collection("catalog").doc("prices").get()).get("items") as PriceItem[]).map((p) => [p.code, p]));
    const prices = await priceDoc();
    const qs = await db.collection("clients").doc(id).collection("quotes").get();
    q1 = { ...(qs.docs[0].data() as Quote), id: qs.docs[0].id };
    expect(q1.lines.length).toBeGreaterThan(0);
    for (const l of q1.lines) {
      expect(l.unitPrice).toBe(prices.get(l.code)!.price);
      expect(l.amount).toBe(l.unitPrice * l.quantity);
    }
    expect(q1.totals.subtotal).toBe(q1.lines.reduce((s, l) => s + l.amount, 0));
    expect(q1.lines.some((l) => l.code === "GBP-OPT")).toBe(true);

    // Admin sửa giá trên "Sheet" rồi đồng bộ lại
    const changed = priceRows.map((r) => (r[0] === "GBP-OPT" ? [...r.slice(0, 5), "9.999.000", r[6]] : r));
    await db.collection("_mock").doc("sheets").set({ priceRows: JSON.stringify(changed) });
    await syncAsAdmin(browser);
    expect((await priceDoc()).get("GBP-OPT")!.price).toBe(9_999_000);

    const again = (await db.collection("clients").doc(id).collection("quotes").doc(q1.id).get()).data() as Quote;
    expect(again.lines).toEqual(q1.lines);
    expect(again.totals).toEqual(q1.totals);

    // Báo giá mới dùng giá mới
    const res = await page.request.post(`/api/clients/${id}/quotes`, { data: { items: [{ code: "GBP-OPT", quantity: 1 }] } });
    expect(res.ok()).toBeTruthy();
    const q2 = (await res.json()) as { version: number; totals: Quote["totals"] };
    expect(q2.version).toBe(2);
    expect(q2.totals.subtotal).toBe(9_999_000);
  });

  test("6. PDF đúng mẫu, lưu đúng thư mục Drive", async ({ page }) => {
    await login(page, "sales1@brando.vn", "Sales Một");
    await page.goto(`/clients/${id}/details?tab=quotes`);
    const card = page.locator(`[data-testid=quote-card][data-version="1"]`);
    await card.getByTestId("make-pdf").click();
    await expect(card.getByTestId("pdf-link")).toBeVisible({ timeout: 15_000 });

    const files = await db.collection("_mock").doc("drive").collection("files").where("quoteId", "==", q1.id).get();
    expect(files.size).toBe(1);
    const f = files.docs[0].data();
    expect(f.folder).toBe(`ROOT_TEST/${clientName}`);
    expect(f.path).toBe(`ROOT_TEST/${clientName}/Bao gia ${clientName} v1.pdf`);
    // Dữ liệu điền vào mẫu khớp báo giá
    expect(f.placeholders.client_name).toBe(clientName);
    expect(f.placeholders.total).toBe(formatVnd(q1.totals.total));
    expect(f.placeholders.quote_number).toBe("v1");
    expect(f.lines).toHaveLength(q1.lines.length);
    for (const key of ["client_name", "issue_date", "valid_until", "owner_name", "subtotal", "vat_amount", "total", "payment_terms", "timeline"]) {
      expect(f.placeholders[key], key).toBeTruthy();
    }

    const quote = (await db.collection("clients").doc(id).collection("quotes").doc(q1.id).get()).data() as Quote & { drivePath: string };
    expect(quote.drivePath).toBe(f.path);
    await card.getByTestId("pdf-link").click();

    // Tải PDF / Excel theo nhận diện BRANDO để gửi khách
    const pdf = await page.request.get(await card.getByTestId("download-pdf").getAttribute("href") as string);
    expect(pdf.ok()).toBeTruthy();
    expect(pdf.headers()["content-type"]).toBe("application/pdf");
    expect((await pdf.body()).subarray(0, 5).toString()).toBe("%PDF-");
    const xlsx = await page.request.get(await card.getByTestId("download-xlsx").getAttribute("href") as string);
    expect(xlsx.ok()).toBeTruthy();
    expect(xlsx.headers()["content-disposition"]).toContain(".xlsx");
    expect((await xlsx.body()).subarray(0, 2).toString()).toBe("PK");
  });
});

test("7. /present không chứa ghi chú nội bộ (kiểm tra HTML trả về)", async ({ page }) => {
  await login(page, "sales1@brando.vn", "Sales Một");
  const name = unique("Present Test");
  const id = await createClient(page, name);
  await researchAndAssess(page, id);

  const SECRET = "GHICHU-NOIBO-XYZ";
  const BUDGET = 987654321;
  await db.collection("clients").doc(id).update({
    "sections.company_info.description": SECRET,
    "sections.meeting_notes.summary": "TOMTAT-GAP-XYZ",
    "business.budget": BUDGET,
    "business.decisionMaker": "NGUOI-QD-XYZ",
  });
  await page.request.post(`/api/clients/${id}/comments`, { data: { section: "company_info", text: "BINHLUAN-XYZ" } });
  await db.collection("clients").doc(id).collection("meetings").add({ feedback: "PHANHOI-XYZ", authorId: "x", createdAt: Date.now() });
  // Đánh dấu câu nói 4T và phản đối bằng chuỗi ASCII để kiểm tra chắc chắn (tránh khác biệt mã hoá Unicode)
  await db.collection("clients").doc(id).collection("assessment").doc("current").update({
    "ai.pitch4T": { tacDung: "CAUNOI1-XYZ", tuongXung: "CAUNOI2-XYZ", tinTuong: "CAUNOI3-XYZ", tangTruong: "CAUNOI4-XYZ" },
    "ai.objections": [{ objection: "PHANDOI-XYZ", response: "XULY-XYZ" }],
  });

  const res = await page.request.get(`/present/${id}`);
  expect(res.status()).toBe(200);
  const html = await res.text();
  expect(html).toContain(name);

  const a = ((await db.collection("clients").doc(id).collection("assessment").doc("current").get()).data() as AssessmentDoc).ai;
  const forbidden = [
    SECRET,
    "TOMTAT-GAP-XYZ",
    String(BUDGET),
    "NGUOI-QD-XYZ",
    "BINHLUAN-XYZ",
    "PHANHOI-XYZ",
    ...Object.values(a.pitch4T),
    ...a.objections.flatMap((o) => [o.objection, o.response]),
  ];
  for (const s of forbidden) expect(html, `HTML lộ: ${s}`).not.toContain(s);
  // Nội dung được phép trình bày
  expect(html).toContain(a.problems[0].title);
});

test("8. Catalog trống (emulator vừa khởi động lại) → tự đồng bộ khi người dùng đăng nhập", async ({ page }) => {
  for (const d of ["prices", "rules", "industries", "stats", "meta"]) await db.collection("catalog").doc(d).delete();
  await login(page, "sales1@brando.vn", "Sales Một"); // sales thường, không phải admin
  await page.getByRole("button", { name: "+ Khách hàng mới" }).click();
  await expect(page.locator("#c-industry option", { hasText: "F&B" })).toHaveCount(1, { timeout: 15_000 });
  await expect(page.getByText("Chưa có danh sách ngành")).toHaveCount(0);
});

test("9. Sales chọn Team X sau đăng nhập → thấy tiêu chí, case, gói Team X; báo giá dùng giá Team X; chỉ admin đổi team", async ({ page, browser }) => {
  await db.collection("_mock").doc("sheets").delete();
  await syncAsAdmin(browser);
  const email = `salesx-${Date.now().toString(36)}@brando.vn`;
  await login(page, email, "Sales Team X", "x");
  await expect(page.getByTestId("current-team")).toContainText("Team X");
  expect((await db.collection("users").doc(await uidOf(email)).get()).get("serviceTeam")).toBe("x");

  const id = await createClient(page, unique("Website SEO Mẫu"));
  await db.collection("clients").doc(id).update({ "inputs.website": "websitemau.vn" });
  await page.goto(`/clients/${id}/details`);
  await expect(page.getByTestId("score-team")).toHaveText("Team X");
  // Thu thập (mock): khám website sâu + tìm báo qua Google News → tự chấm, sales không phải nhập.
  await page.getByTestId("run-research").click();
  await expect(page.getByTestId("level-WEB-POSTS")).toHaveText("Yếu", { timeout: 20_000 });
  await expect(page.getByTestId("criterion-WEB-POSTS")).toContainText("37 bài");
  await expect(page.getByTestId("level-PRESS-BIG")).toHaveText("Trung bình");
  await expect(page.getByTestId("level-ENTITY")).toHaveText("Yếu");
  // Bài trùng tên nhưng chưa chắc của khách: cảnh báo sales, không tính vào số bài. Màn hình 5 bước cũng phải hiện.
  await expect(page.getByTestId("brand-check")).toContainText("1 kết quả chưa chắc của khách");
  await expect(page.getByTestId("criterion-PRESS-BIG")).toContainText("app chưa tính");
  // DataForSEO tắt: DR và traffic chờ Claude lấy qua kết nối, hoặc sales nhập tay.
  await expect(page.getByTestId("criteria-need").getByTestId("criterion-SEO-DR")).toHaveCount(1);
  await expect(page.getByTestId("criteria-need").getByTestId("criterion-SEO-TRAFFIC")).toHaveCount(1);
  // Mục app tự đo nằm trong phần thu gọn; phần "Sales cần nhập" chỉ còn ô phải điền.
  await expect(page.getByTestId("criteria-auto").getByTestId("criterion-WEB-POSTS")).toHaveCount(1);
  await expect(page.getByTestId("criteria-need").getByTestId("criterion-WEB-POSTS")).toHaveCount(0);
  await expect(page.getByTestId("criterion-AREA")).toHaveCount(0); // tiêu chí Agency không hiện
  // Sales xác nhận entity → nhận diện case X1.
  await page.getByTestId("criteria-auto").locator("summary").click(); // sửa mục app đã tự đo
  await page.getByLabel("Mức Social entity đồng bộ NAP").selectOption("Yếu");
  await expect(page.getByTestId("case-suggestion")).toContainText("X1");

  await page.goto(`/clients/${id}?step=2`);
  await expect(page.getByTestId("page-2").getByTestId("brand-check")).toContainText("1 kết quả chưa chắc của khách");
  await expect(page.getByTestId("result-PRESS-BIG")).toContainText("app chưa tính");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/2-canh-bao-thuong-hieu.png`, fullPage: true });

  await page.goto(`/clients/${id}/details?tab=services`);
  const pkg = page.getByTestId("std-package-X1-T");
  await expect(pkg).toContainText("Giải pháp: 50 từ khóa + 3 GP + 1 báo tỉnh");
  await expect(pkg).toContainText(formatVnd(5_500_000));
  await pkg.getByRole("button", { name: "Chọn & tuỳ chỉnh" }).click();
  await page.getByTestId("use-selection").click();
  await page.getByTestId("create-quote").click();
  await expect(page.getByTestId("quote-card")).toHaveCount(1, { timeout: 15_000 });
  const q = (await db.collection("clients").doc(id).collection("quotes").get()).docs[0].data() as Quote;
  expect(q.lines.map((l) => [l.code, l.quantity, l.unitPrice])).toEqual([
    ["KW-50", 1, 1_200_000],
    ["GP", 3, 900_000],
    ["PRESS-LOCAL", 1, 1_600_000],
  ]);
  expect(q.totals.subtotal).toBe(5_500_000);

  // Đã chọn team thì sales không tự đổi được; admin đổi được.
  const self = await page.request.post("/api/me/service-team", { data: { serviceTeam: "agency" } });
  expect(self.status()).toBe(403);
  const admin = await newUserPage(browser, "admin@brando.vn", "Quản Trị");
  const res = await admin.request.patch(`/api/admin/users/${await uidOf(email)}`, { data: { serviceTeam: "agency" } });
  expect(res.ok(), await res.text()).toBeTruthy();
  await admin.context().close();
  await expect(page.getByTestId("current-team")).toContainText("Team Agency", { timeout: 10_000 });
});

test("8. Trưởng nhóm duyệt tài khoản chờ duyệt của team mình", async ({ browser, page }) => {
  const tag = Date.now().toString(36);
  const leadEmail = `truongnhom${tag}@brando.vn`;
  const lead = await newUserPage(browser, leadEmail, "Trưởng Nhóm X");
  await db.collection("users").doc(await uidOf(leadEmail)).update({ role: "lead", serviceTeam: "x", teamId: `team-${tag}` });

  // Một người mới chọn Team X, một người mới chọn Team Agency
  const email = `moix${tag}@gmail.com`;
  await submitLogin(page, email, "Người Mới X");
  await page.getByTestId("choose-team-x").click();
  await expect(page.getByTestId("pending-team")).toContainText("Team X");
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  const otherEmail = `moiagency${tag}@gmail.com`;
  await submitLogin(otherPage, otherEmail, "Người Mới Agency");
  await otherPage.getByTestId("choose-team-agency").click();
  await expect(otherPage.getByTestId("pending-team")).toContainText("Agency");

  await lead.goto("/admin");
  await expect(lead.getByRole("heading", { name: "Duyệt tài khoản" })).toBeVisible();
  await expect(lead.getByTestId("pending-user").filter({ hasText: otherEmail })).toHaveCount(0);
  // Trưởng nhóm không duyệt được người team khác, cũng không đổi được vai trò
  const denied = await lead.request.patch(`/api/admin/users/${await uidOf(otherEmail)}`, { data: { approved: true, active: true } });
  expect(denied.status()).toBe(403);
  const noRole = await lead.request.patch(`/api/admin/users/${await uidOf(email)}`, { data: { role: "admin" } });
  expect(noRole.status()).toBe(403);

  const row = lead.getByTestId("pending-user").filter({ hasText: email });
  await row.getByRole("button", { name: "Duyệt" }).click();
  await expect(row).toHaveCount(0);
  await expect(page.getByTestId("current-user")).toHaveText("Người Mới X", { timeout: 20_000 });
  const saved = (await db.collection("users").doc(await uidOf(email)).get()).data()!;
  expect(saved.teamId).toBe(`team-${tag}`);
  expect(saved.approvedBy).toBe(await uidOf(leadEmail));
  await other.close();
  await lead.context().close();
});

test("9. Tạo hồ sơ trùng tên hoặc trùng link Maps thì được cảnh báo, ngành tự nhập được", async ({ page }) => {
  await login(page, "sales1@brando.vn", "Sales Một");
  const name = unique("Nhà Hàng Trùng");
  await createClient(page, name);

  const sameName = await page.request.post("/api/clients", {
    data: { name: name.toUpperCase(), industry: "F&B", inputs: { website: "khac.vn" } },
  });
  expect(sameName.status()).toBe(409);
  expect((await sameName.json()).error).toContain("trùng tên");

  const sameMaps = await page.request.post("/api/clients", {
    data: { name: unique("Tên Khác"), industry: "F&B", inputs: { mapsUrl: `https://maps.google.com/?q=${encodeURIComponent(name)}` } },
  });
  expect(sameMaps.status()).toBe(409);

  // Qua giao diện: cảnh báo hiện ra, bấm "Vẫn tạo hồ sơ" thì tạo được; ngành "Khác" tự nhập
  await page.goto("/clients");
  await page.getByRole("button", { name: "+ Khách hàng mới" }).click();
  await page.getByLabel("Tên doanh nghiệp *").fill(name);
  await page.getByLabel("Ngành *").selectOption({ label: "Khác (tự nhập)…" });
  await page.getByTestId("c-industry-other").fill("Công nghệ");
  await page.getByTestId("links-input").fill("congnghe.vn");
  await page.getByTestId("links-input").blur();
  await page.getByRole("button", { name: "Tạo hồ sơ và gửi Claude quét" }).click();
  await expect(page.getByTestId("duplicate-warning")).toContainText("Sales Một");
  await page.getByTestId("create-anyway").click();
  await page.waitForURL("**/clients/**");
  await page.getByTestId("client-info").click();
  await expect(page.getByTestId("client-industry")).toHaveValue("Công nghệ");
});


test("10. Admin theo dõi luồng dữ liệu: Claude trên PC nhận việc, gửi kết quả, sale kiểm, chấm theo team của khách, /present có kết quả quét", async ({ page, browser }) => {
  await syncAsAdmin(browser);
  const email = `flowx-${Date.now().toString(36)}@brando.vn`;
  await login(page, email, "Sales Luồng X", "x");
  const name = unique("Khách Luồng");
  const id = await createClient(page, name);
  expect((await page.request.post(`/api/clients/${id}/scan`, { data: { kind: "scan" } })).ok()).toBeTruthy();
  expect((await page.request.get("/api/admin/flow")).status()).toBe(403);

  // Admin thuộc Team Agency nhưng khách của Team X thì vẫn chấm theo Team X.
  const admin = await newUserPage(browser, "admin@brando.vn", "Quản Trị");
  await admin.goto(`/clients/${id}/details`);
  await expect(admin.getByTestId("score-team")).toHaveText("Team X");

  // Dọn Hàng chờ của các test trước để Claude nhận đúng khách này.
  for (const d of (await db.collection("scanQueue").where("status", "in", ["waiting", "running"]).get()).docs)
    if (d.get("clientId") !== id) await d.ref.update({ status: "cancelled" });
  await db.collection("config").doc("runner").delete();
  await admin.goto("/flow");
  const pc = admin.getByTestId("flow-runner");
  await expect(pc).toHaveAttribute("data-health", "never");
  await expect(pc).toContainText("Chưa kết nối");
  const row = admin.getByTestId("flow-row").filter({ hasText: name });
  await expect(row.getByTestId("flow-picked")).toHaveAttribute("data-state", "doing");

  const rid = (await db.collection("scanQueue").where("clientId", "==", id).get()).docs[0].id;
  const job = await (await admin.request.post("/api/runner/check")).json();
  expect(job).toMatchObject({ state: "job", request: { id: rid } });
  await expect(pc).toHaveAttribute("data-health", "working");
  await expect(pc).toContainText(name);
  await expect(row.getByTestId("flow-picked")).toContainText("Claude trên PC");
  await expect(row.getByTestId("flow-scanning")).toHaveAttribute("data-state", "doing");

  const text = JSON.stringify({
    khach: name,
    chi_so: [{ ma: "WEB-POSTS", gia_tri: 7 }],
    nhan_dinh: "NHANDINH-XYZ",
    van_de: [{ van_de: "Website mới có 7 bài", giai_phap: "Viết bài đều mỗi tuần" }],
    can_sale_xac_nhan: ["XACNHAN-XYZ"],
  });
  const saved = await admin.request.post(`/api/scan-queue/${rid}/result`, { data: { text, auto: true } });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  await expect(pc).toHaveAttribute("data-health", "ok");
  expect((await admin.request.post("/api/scan-queue/alert", { data: { kind: "limit", note: "GIOIHAN-XYZ" } })).ok()).toBeTruthy();
  await admin.reload();
  await expect(row.getByTestId("flow-result")).toHaveAttribute("data-state", "done");
  await expect(row.getByTestId("flow-checked")).toHaveAttribute("data-state", "doing");
  await expect(row.getByTestId("flow-warnings")).toContainText("Claude chưa trả");
  await expect(admin.getByTestId("flow-alerts")).toContainText("GIOIHAN-XYZ");
  await row.getByTestId("flow-raw").click();
  await expect(row.getByTestId("flow-raw-text")).toContainText("Website mới có 7 bài");
  if (process.env.FLOW_SHOT) await admin.screenshot({ path: process.env.FLOW_SHOT, fullPage: true });

  // Còn điểm chờ sale kiểm thì chưa trình bày kết quả; sale xác nhận rồi mới hiện.
  expect(await (await admin.request.get(`/present/${id}`)).text()).not.toContain("Website mới có 7 bài");
  await db.collection("clients").doc(id).update({ "business.scanConfirmed": rid });
  await expect(row.getByTestId("flow-checked")).toHaveAttribute("data-state", "done");
  await expect(row.getByTestId("flow-scored")).toHaveAttribute("data-state", "done");
  await db.collection("config").doc("runner").set({ lastCheckAt: Date.now() - 20 * 60_000 });
  await expect(pc).toContainText("Đã ngừng");
  const html = await (await admin.request.get(`/present/${id}`)).text();
  expect(html).toContain("Website mới có 7 bài");
  for (const s of ["NHANDINH-XYZ", "XACNHAN-XYZ"]) expect(html).not.toContain(s);
  await admin.context().close();
});

/** Thêm tiêu chí Facebook, Instagram vào Bộ chuẩn đã đồng bộ, để có agent mạng xã hội. Lần đồng bộ sau trả lại như cũ. */
const addSocialCriteria = () =>
  db.collection("catalog").doc("packages").update({
    criteria: FieldValue.arrayUnion(
      ...[["FB-FREQ", "Facebook"], ["IG-FREQ", "Instagram"]].map(([code, channel]) => ({ code, channel, label: "Tần suất đăng bài", how: "", weak: "< 3", mid: "3 - 5", strong: "> 5", note: "" })),
    ),
  });

test("10b. Nền tảng chặn: giữ số đã đọc, tạm ngừng nền tảng, báo admin; không agent nào đọc được số thì giữ kết quả cũ", async ({ page, browser }) => {
  await syncAsAdmin(browser);
  await addSocialCriteria();
  await login(page, "sales1@brando.vn", "Sales Một");
  const id = await createClient(page, unique("Khách Chặn"));
  await db.collection("clients").doc(id).update({ inputs: { fanpage: "https://facebook.com/chan" }, serviceTeam: "agency" });
  const admin = await newUserPage(browser, "admin@brando.vn", "Quản Trị");
  const post = async (url: string, data: unknown = {}) => (await admin.request.post(url, { data })).json();
  const paused = async () => ((await db.collection("config").doc("scan").get()).get("pausedPlatforms") ?? []) as string[];
  const start = async () => {
    for (const d of (await db.collection("scanQueue").where("status", "in", ["waiting", "running"]).get()).docs) await d.ref.update({ status: "cancelled" });
    const { id: rid } = await (await page.request.post(`/api/clients/${id}/scan`, { data: { kind: "scan" } })).json();
    return rid as string;
  };
  try {
    let rid = await start();
    let r = await post("/api/runner/check");
    expect(r).toMatchObject({ state: "job", request: { id: rid }, agents: [{ key: "discover" }], finished: 0 });
    // Sale không nộp thay được; kết quả của agent khác bị từ chối.
    expect((await page.request.post(`/api/scan-queue/${rid}/agent`, { data: { agent: "discover", text: "{}" } })).status()).toBe(403);
    expect((await admin.request.post(`/api/scan-queue/${rid}/agent`, { data: { agent: "facebook", text: "{}" } })).status()).toBe(409);
    r = await post(`/api/scan-queue/${rid}/agent`, { agent: "discover", text: JSON.stringify({ kenh: [] }) });
    // Maps và Facebook được giao cùng lúc; nộp Facebook trước không làm Maps bị giao lại từ đầu.
    expect(r.agents.map((a: { key: string }) => a.key)).toEqual(["maps", "facebook"]);
    const tries = async (key: string) => (await db.collection("scanQueue").doc(rid).get()).get("agents").find((a: { key: string }) => a.key === key).tries;
    const seen: string[] = [];
    while (r.state === "job") {
      const { key } = r.agents.at(-1) as { key: string };
      if (seen.length === 1) expect(await tries("maps")).toBe(1);
      seen.push(key);
      const text =
        key === "facebook"
          ? { chi_so: [], bi_chan: "CHAN-XYZ" }
          : key === "summary"
            ? { nhan_dinh: "ok", van_de: [] }
            : { chi_so: [{ ma: "MAP-REV", gia_tri: 5 }] };
      r = await post(`/api/scan-queue/${rid}/agent`, { agent: key, text: JSON.stringify(text) });
    }
    expect(r).toMatchObject({ state: "done" });
    expect(seen).toContain("facebook");
    expect(seen).not.toContain("instagram"); // không tìm thấy kênh thì không giao
    expect(await paused()).toContain("facebook");
    const scan = (await db.collection("clients").doc(id).get()).get("scan");
    expect(scan.values["MAP-REV"].num).toBe(5);
    expect(JSON.stringify(scan.unknown)).toContain("CHAN-XYZ");
    expect((await db.collection("clients").doc(id).collection("scanRuns").doc(rid).get()).get("parts")).toBeUndefined();

    // Lượt sau hỏng hết: Facebook đang tạm ngừng nên không được giao, kết quả cũ còn nguyên.
    rid = await start();
    r = await post("/api/runner/check");
    while (r.state === "job") {
      expect(r.agents.map((a: { key: string }) => a.key)).not.toContain("facebook");
      r = await post(`/api/scan-queue/${rid}/agent`, { agent: r.agents[0].key, fail: "Mất mạng" });
    }
    expect(r.error).toContain("Mất mạng");
    expect((await db.collection("scanQueue").doc(rid).get()).get("status")).toBe("failed");
    expect((await db.collection("clients").doc(id).get()).get("scan.values.MAP-REV.num")).toBe(5);
  } finally {
    await db.collection("config").doc("scan").set({ pausedPlatforms: [] }, { merge: true });
    await admin.context().close();
  }
});

test("11. Đi hết 5 bước: dán link → Claude trên PC quét → kiểm → mục tiêu → giải pháp → báo giá → khách băn khoăn → soạn lại → chốt", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const shot = async (p: typeof page, name: string) => {
    if (!process.env.SHOTS) return;
    await p.evaluate(() => window.scrollTo(0, 0));
    await p.waitForTimeout(400); // chờ lật trang xong
    await p.screenshot({ path: `${process.env.SHOTS}/${name}.png`, fullPage: true });
  };
  await syncAsAdmin(browser);
  await addSocialCriteria();
  await page.setViewportSize({ width: 1280, height: 800 });
  await login(page, "sales1@brando.vn", "Sales Một");
  // Hàng chờ của các bài thử trước không được chen vào.
  for (const d of (await db.collection("scanQueue").where("status", "in", ["waiting", "running"]).get()).docs) await d.ref.update({ status: "cancelled" });

  // Bước 1: một ô dán nhiều link, app tự nhận kênh và gửi quét.
  const name = unique("Quán Cơm Nhà");
  await page.goto("/clients");
  await page.getByRole("button", { name: "+ Khách hàng mới" }).click();
  await page.getByLabel("Tên doanh nghiệp *").fill(name);
  await page.getByLabel("Ngành *").selectOption("F&B");
  await page.getByTestId("links-input").fill(`https://maps.app.goo.gl/${Date.now()}\nfacebook.com/quancomnha https://zalo.me/quancomnha`);
  await page.getByTestId("links-input").blur();
  await expect(page.getByTestId("link-rows").getByRole("listitem")).toHaveCount(3);
  const submit = page.getByRole("button", { name: "Tạo hồ sơ và gửi Claude quét" });
  await expect(submit).toBeDisabled(); // còn link lạ chưa chọn kênh
  await shot(page, "1-link");
  await page.getByTestId("link-rows").getByRole("listitem").filter({ hasText: "zalo" }).getByRole("button", { name: "Bỏ" }).click();
  await submit.click();
  await page.waitForURL("**/clients/*?step=2");
  const id = new URL(page.url()).pathname.split("/").pop()!;
  const at = (n: number) => page.getByTestId(`page-${n}`);
  await expect(page.getByTestId("scan-progress")).toContainText("Đang chờ Claude quét, thứ 1 trong hàng");

  // Claude trên PC: xem Hàng chờ, nộp sai khuôn thì được báo lỗi, nộp đúng thì xong.
  const pc = await newUserPage(browser, "admin@brando.vn", "Quản Trị");
  await pc.goto("/runner");
  await pc.getByRole("button", { name: "Xem Hàng chờ" }).click();
  await expect(pc.getByTestId("runner-title")).toContainText(`CÓ VIỆC: ${name}`);
  await expect(pc.getByTestId("runner-prompt")).toContainText("facebook.com/quancomnha");
  await expect(page.getByTestId("scan-progress")).toContainText("Claude đang đọc các kênh");
  await expect(page.getByTestId("runner-status").first()).toHaveAttribute("data-health", "working");
  await shot(pc, "claude-tren-pc");
  const panel = (key: string) => pc.getByTestId(`runner-agent-${key}`);
  const submitAgent = async (key: string, result: unknown) => {
    await panel(key).getByLabel(/^Kết quả/).fill(typeof result === "string" ? result : JSON.stringify(result));
    await panel(key).getByRole("button", { name: /^Nộp kết quả/ }).click();
  };
  const failAgent = async (key: string) => {
    await panel(key).getByLabel(/^Lý do không quét được/).fill("Trang không tải");
    await panel(key).getByRole("button", { name: /^Không quét được/ }).click();
  };
  await submitAgent("discover", "không phải JSON");
  await expect(panel("discover").getByTestId("runner-errors")).toContainText("LỖI");
  await submitAgent("discover", {
    agent: "discover",
    khach: "Tiệm Khác Hẳn",
    kenh: [
      { nen_tang: "website", link: "https://quancomnha.vn", khop: "Link ở Fanpage", chac_chan: true },
      { nen_tang: "instagram", link: "https://www.instagram.com/quancomnha", khop: "Chỉ trùng tên", chac_chan: false },
    ],
    can_sale_xac_nhan: ["Có hai Fanpage gần giống tên"],
  });
  // Google Maps và Facebook chạy cùng lúc, Instagram chờ Facebook xong. Mỗi agent chỉ có tiêu chí của mình.
  await expect(panel("maps")).toBeVisible();
  await expect(panel("facebook")).toBeVisible();
  await expect(panel("instagram")).toHaveCount(0);
  await expect(panel("maps").getByTestId("runner-prompt")).toContainText("- MAP-REV");
  await expect(panel("maps").getByTestId("runner-prompt")).not.toContainText("- FB-");
  for (const [key, state] of [["discover", "done"], ["maps", "running"], ["facebook", "running"], ["instagram", "waiting"]])
    await expect(page.getByTestId(`agent-${key}`)).toHaveAttribute("data-state", state);
  await shot(pc, "agent-tren-pc");
  await shot(page, "2-tien-do-agent");
  // Tải lại trang giữa chừng vẫn còn đủ các agent đang dở.
  await pc.reload();
  await pc.getByRole("button", { name: "Xem Hàng chờ" }).click();
  // Nộp Facebook không làm mất chữ đang gõ ở khung Google Maps.
  await panel("maps").getByLabel(/^Kết quả/).fill("đang gõ dở");
  await failAgent("facebook");
  await expect(panel("instagram")).toBeVisible();
  await expect(panel("facebook")).toHaveCount(0);
  await expect(panel("maps").getByLabel(/^Kết quả/)).toHaveValue("đang gõ dở");
  await submitAgent("maps", {
    agent: "maps",
    chi_so: [
      { ma: "MAP-REV", gia_tri: 62 },
      { ma: "MAP-NAME", gia_tri: "Không vi phạm" },
      { ma: "AREA", gia_tri: "khu dân cư local" },
    ],
  });
  await expect(panel("maps")).toHaveCount(0);
  await expect(panel("summary")).toHaveCount(0); // còn Instagram đang chạy
  await failAgent("instagram");
  await submitAgent("summary", { agent: "summary", nhan_dinh: "NHANDINH-NOIBO", van_de: [] });
  await expect(pc.getByTestId("runner-title")).toHaveText("ĐÃ NHẬN KẾT QUẢ");
  const state = (await db.collection("config").doc("runner").get()).data()!;
  expect(state.nextCheckAt - state.lastDoneAt).toBe(60_000);
  await pc.getByRole("button", { name: "Xem Hàng chờ" }).click();
  await expect(pc.getByTestId("runner-title")).toHaveText("KHÔNG CÓ VIỆC");
  const idle = (await db.collection("config").doc("runner").get()).data()!;
  expect(idle.nextCheckAt - idle.lastCheckAt).toBe(300_000);

  // Bước 2: chưa kiểm thương hiệu thì chưa đi tiếp được.
  await expect(at(2).getByTestId("confirm-brand")).toBeVisible();
  await page.getByTestId("step-3").click();
  await expect(at(3).getByTestId("blocked-by-review")).toBeVisible();
  await page.getByTestId("step-2").click();
  await expect(at(2).getByTestId("confirm-brand-ok")).toBeDisabled();
  await at(2).getByRole("checkbox", { name: "Có hai Fanpage gần giống tên" }).click();
  await expect(at(2).getByTestId("confirm-brand-ok")).toBeDisabled(); // Claude ghi tên khách khác, sale phải kiểm
  await at(2).getByRole("checkbox", { name: /Tiệm Khác Hẳn/ }).click();
  await at(2).getByRole("checkbox", { name: /instagram\.com\/quancomnha/ }).click();
  await expect(at(2).getByTestId("found-channels")).toContainText("Link ở Fanpage");
  await shot(page, "2-ket-qua-cho-kiem");
  await at(2).getByTestId("confirm-brand-ok").click();
  await expect(at(2).getByTestId("confirm-brand")).toHaveCount(0);
  // Kênh chắc đúng được điền vào ô link còn trống, kênh chưa chắc thì không.
  const inputs = (await db.collection("clients").doc(id).get()).get("inputs");
  expect(inputs).toMatchObject({ website: "https://quancomnha.vn", fanpage: "facebook.com/quancomnha" });
  expect(inputs.instagram).toBeUndefined();
  await expect(at(2).getByTestId("result-MAP-REV")).toContainText("Yếu");
  await shot(page, "2-ket-qua");

  // Bước 3: mục tiêu → điểm mạnh, điểm yếu, case.
  await at(2).getByTestId("to-step-3").click();
  await expect(at(2)).toBeHidden();
  await at(3).getByTestId("goal-awareness").click();
  await expect(at(3).getByTestId("strengths")).toContainText("Tên Map");
  await expect(at(3).getByTestId("weaknesses")).toContainText("Số review");
  await at(3).getByTestId("case-select").selectOption("M1");
  await at(3).getByLabel("Ngân sách cả đợt (đồng)").fill("8000000");
  await at(3).getByLabel("Ngân sách cả đợt (đồng)").blur();
  await at(3).getByLabel("Khó khăn lớn nhất hiện tại?").fill("Ít khách buổi tối");
  await at(3).getByLabel("Khó khăn lớn nhất hiện tại?").blur();
  await expect(at(3)).toContainText("Đã trả lời 1 câu");
  await expect.poll(async () => (await db.collection("clients").doc(id).get()).get("business.budget")).toBe(8_000_000);
  await shot(page, "3-nhan-dinh");

  // Trợ lý biết đang ở bước nào và không gửi tên khách.
  await page.getByTestId("assistant-open").click();
  await page.getByLabel("Câu hỏi cho trợ lý").fill(`${name} nên làm gì trước?`);
  await page.getByTestId("assistant").getByRole("button", { name: "Gửi" }).click();
  await expect(page.getByTestId("assistant-answer")).toContainText("Bước 3");
  await expect(page.getByTestId("assistant-answer")).toContainText("[khách]");
  await expect(page.getByTestId("assistant-answer")).not.toContainText(name);
  await shot(page, "tro-ly");
  await page.getByRole("button", { name: "Đóng trợ lý" }).click();

  // Bước 4: sửa một phần, trang trình bày có giải pháp nhưng không lộ nội bộ, bỏ câu có số không nguồn.
  await at(3).getByTestId("to-step-4").click();
  await expect(at(4).getByTestId("part-situation")).toContainText("62");
  await expect(at(4).getByTestId("part-plan")).toContainText("Tối ưu Google Business Profile");
  await at(4).getByRole("button", { name: "Sửa Nguyên nhân" }).click();
  await at(4).getByRole("textbox", { name: "Nguyên nhân" }).fill("Quán chưa xin đánh giá sau bữa ăn\nDoanh thu sẽ tăng 300%");
  await at(4).getByTestId("part-cause").getByRole("button", { name: "Lưu" }).click();
  await expect(at(4).getByTestId("part-cause")).toContainText("Sale đã sửa");
  await at(4).getByLabel("Khách phản hồi").fill("PHANHOI-NOIBO");
  await at(4).getByRole("button", { name: "Lưu ghi chú" }).click();
  await expect(at(4).getByTestId("meeting-log")).toContainText("Sales Một: PHANHOI-NOIBO");
  const html = await (await page.request.get(`/present/${id}`)).text();
  expect(html).toContain("Quán chưa xin đánh giá sau bữa ăn");
  for (const s of ["300%", "PHANHOI-NOIBO", "NHANDINH-NOIBO", "8000000", "8.000.000", "Có hai Fanpage"]) expect(html, s).not.toContain(s);
  await page.getByTestId("step-5").click();
  await expect(at(5)).toContainText("Chưa chốt thông tin với khách");
  await page.goBack(); // nút quay lại của trình duyệt lật về bước trước
  await expect(at(4)).toBeVisible();
  await at(4).getByRole("button", { name: "Lấy theo gói gợi ý" }).click();
  await expect(at(4).getByLabel("Ngân sách cả đợt (đồng)")).toHaveValue("8000000"); // lấy từ Bước 3
  await shot(page, "4-giai-phap");
  await at(4).getByTestId("save-agreed").click();

  // Bước 5: hai gói theo ngân sách, tạo, tải, gửi.
  await expect(at(5)).toBeVisible();
  await expect(at(5).getByTestId("pick-M1-T")).toContainText(formatVnd(7_500_000));
  await expect(at(5).getByTestId("pick-M1-C")).toContainText("Vượt ngân sách");
  await shot(page, "5-chon-goi");
  await at(5).getByTestId("pick-M1-T").getByRole("button", { name: "Chọn gói này" }).click();
  await at(5).getByLabel("Thêm dịch vụ").selectOption("KOC-VN");
  await at(5).getByLabel("Giá thoả thuận KOC nội địa").fill("1000000");
  await expect(at(5).getByTestId("builder-total")).toHaveText(formatVnd(9_180_000));
  await shot(page, "5-soan-bao-gia");
  await at(5).getByTestId("create-quote").click();
  const v1 = page.locator('[data-testid=quote-card][data-version="1"]').and(at(5).getByTestId("quote-card"));
  await expect(v1).toBeVisible();
  for (const [btn, type] of [["download-pdf", "application/pdf"], ["download-xlsx", "spreadsheetml"]] as const) {
    const res = await page.request.get((await v1.getByTestId(btn).getAttribute("href"))!);
    expect(res.headers()["content-type"]).toContain(type);
  }
  await v1.getByTestId("mark-sent").click();
  await expect(v1.getByTestId("quote-status")).toHaveText("Đã gửi");

  // Khách băn khoăn → soạn bản mới từ bản cũ → chốt.
  await v1.getByTestId("mark-consider").click();
  await v1.getByLabel("Khách muốn mức nào?").fill("Bớt phần KOC");
  await v1.getByRole("button", { name: "Lưu tình hình" }).click();
  await expect(v1).toContainText("Khách băn khoăn về giá");
  await shot(page, "5-theo-doi");
  if (process.env.SHOTS) {
    const extra = await page.context().newPage();
    await extra.goto(`/present/${id}`);
    await shot(extra, "trinh-bay");
    await extra.setViewportSize({ width: 390, height: 800 });
    for (const n of [2, 5]) {
      await extra.goto(`/clients/${id}?step=${n}`);
      await expect(extra.getByTestId(`page-${n}`)).toBeVisible();
      await shot(extra, `dien-thoai-${n}`);
    }
    await extra.close();
  }
  await v1.getByTestId("revise").click();
  await expect(at(5).getByLabel("Giá thoả thuận KOC nội địa")).toHaveValue("1000000");
  await at(5).getByTestId("line-KOC-VN").getByRole("button", { name: "Bỏ" }).click();
  await at(5).getByTestId("create-quote").click();
  const v2 = page.locator('[data-testid=quote-card][data-version="2"]').and(at(5).getByTestId("quote-card"));
  await expect(v2).toContainText("sửa từ v1");
  await v2.getByTestId("mark-sent").click();
  await expect(v1.getByTestId("quote-status")).toHaveText("Đã thay bằng bản mới");
  await v2.getByTestId("mark-won").click();
  await expect(page.getByTestId("client-status")).toHaveText("Chốt");
  await shot(page, "5-da-chot");

  // Đổi mục tiêu sau khi chốt: bước sau báo "Cần xem lại", báo giá cũ giữ nguyên.
  await page.getByTestId("step-3").click();
  await at(3).getByTestId("goal-both").click();
  await expect(page.getByTestId("step-4")).toContainText("Cần xem lại");
  await pc.context().close();
});

test("12. Bước 1 tách theo team: sales thấy team của mình, admin chọn team cho khách, lệnh quét đúng tiêu chí team đó", async ({ page, browser }) => {
  await syncAsAdmin(browser);
  const sales = await newUserPage(browser, "sales1@brando.vn", "Sales Một");
  await sales.goto("/clients");
  await sales.getByRole("button", { name: "+ Khách hàng mới" }).click();
  await expect(sales.getByTestId("new-client-team")).toContainText("Team Agency");
  await expect(sales.getByLabel("Team tư vấn *")).toHaveCount(0);

  await login(page, "admin@brando.vn", "Quản Trị");
  const name = unique("Nha khoa Team X");
  await page.goto("/clients");
  await page.getByRole("button", { name: "+ Khách hàng mới" }).click();
  await page.getByLabel("Team tư vấn *").selectOption("x");
  await page.getByLabel("Tên doanh nghiệp *").fill(name);
  await page.getByLabel("Ngành *").selectOption("F&B");
  await page.getByTestId("links-input").fill("facebook.com/nhakhoax");
  await page.getByTestId("links-input").blur();
  await expect(page.getByTestId("missing-links")).toContainText("Website, Google Maps");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/chon-team.png` });
  await page.getByRole("button", { name: "Tạo hồ sơ và gửi Claude quét" }).click();
  await page.waitForURL("**/clients/*?step=2");
  await expect(page.getByTestId("client-team")).toHaveText("Team X");
  await page.getByTestId("step-1").click();
  await expect(page.getByTestId("links-team")).toContainText("Team X");
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/buoc-1-team.png` });
  const id = new URL(page.url()).pathname.split("/").pop()!;
  const queued = (await db.collection("scanQueue").where("clientId", "==", id).get()).docs[0];
  expect(queued.data().serviceTeam).toBe("x");
  await queued.ref.update({ status: "cancelled" });
});
