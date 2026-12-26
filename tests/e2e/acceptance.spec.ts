// Tiêu chí nghiệm thu (SPEC mục 9). Chạy: npm run test:e2e
import { expect, test } from "@playwright/test";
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

  await Promise.all([a.goto(`/clients/${id}`), b.goto(`/clients/${id}`)]);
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
    await page.goto(`/clients/${id}`);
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

    await page.goto(`/clients/${id}?tab=assessment`);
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

    await page.goto(`/clients/${id}?tab=services`);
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
    await page.goto(`/clients/${id}?tab=quotes`);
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
  await page.goto(`/clients/${id}`);
  await expect(page.getByTestId("score-team")).toHaveText("Team X");
  // Thu thập (mock): khám website sâu + tìm báo qua Google News → tự chấm, sales không phải nhập.
  await page.getByTestId("run-research").click();
  await expect(page.getByTestId("level-WEB-POSTS")).toHaveText("Yếu", { timeout: 20_000 });
  await expect(page.getByTestId("criterion-WEB-POSTS")).toContainText("37 bài");
  await expect(page.getByTestId("level-PRESS-BIG")).toHaveText("Trung bình");
  await expect(page.getByTestId("level-ENTITY")).toHaveText("Yếu");
  // DR và traffic tự điền từ DataForSEO (mock: điểm 8/100, 500 traffic) → không phải tra Ahrefs.
  await expect(page.getByTestId("level-SEO-DR")).toHaveText("Yếu");
  await expect(page.getByTestId("level-SEO-TRAFFIC")).toHaveText("Yếu");
  // Mục app tự đo nằm trong phần thu gọn; phần "Sales cần nhập" chỉ còn ô phải điền.
  await expect(page.getByTestId("criteria-auto").getByTestId("criterion-WEB-POSTS")).toHaveCount(1);
  await expect(page.getByTestId("criteria-auto").getByTestId("criterion-SEO-DR")).toHaveCount(1);
  await expect(page.getByTestId("criteria-need").getByTestId("criterion-WEB-POSTS")).toHaveCount(0);
  await expect(page.getByTestId("criterion-AREA")).toHaveCount(0); // tiêu chí Agency không hiện
  // Sales xác nhận entity → nhận diện case X1.
  await page.getByTestId("criteria-auto").locator("summary").click(); // sửa mục app đã tự đo
  await page.getByLabel("Mức Social entity đồng bộ NAP").selectOption("Yếu");
  await expect(page.getByTestId("case-suggestion")).toContainText("X1");

  await page.goto(`/clients/${id}?tab=services`);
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
  await page.getByLabel("Website").fill("congnghe.vn");
  await page.getByRole("button", { name: "Tạo hồ sơ" }).click();
  await expect(page.getByTestId("duplicate-warning")).toContainText("Sales Một");
  await page.getByTestId("create-anyway").click();
  await page.waitForURL("**/clients/**");
  await expect(page.getByTestId("client-industry")).toHaveValue("Công nghệ");
});


test("10. Admin theo dõi luồng dữ liệu: sao chép lệnh, dán kết quả, chấm theo team của khách, /present có kết quả quét", async ({ page, browser }) => {
  await syncAsAdmin(browser);
  const email = `flowx-${Date.now().toString(36)}@brando.vn`;
  await login(page, email, "Sales Luồng X", "x");
  const name = unique("Khách Luồng");
  const id = await createClient(page, name);
  expect((await page.request.post(`/api/clients/${id}/scan`, { data: { kind: "scan" } })).ok()).toBeTruthy();
  expect((await page.request.get("/api/admin/flow")).status()).toBe(403);

  // Admin thuộc Team Agency nhưng khách của Team X thì vẫn chấm theo Team X.
  const admin = await newUserPage(browser, "admin@brando.vn", "Quản Trị");
  await admin.goto(`/clients/${id}`);
  await expect(admin.getByTestId("score-team")).toHaveText("Team X");

  await admin.goto("/flow");
  const row = admin.getByTestId("flow-row").filter({ hasText: name });
  await expect(row.getByTestId("flow-picked")).toHaveAttribute("data-state", "doing");

  const rid = (await db.collection("scanQueue").where("clientId", "==", id).get()).docs[0].id;
  expect((await admin.request.post(`/api/scan-queue/${rid}`, { data: { action: "start" } })).ok()).toBeTruthy();
  await expect(row.getByTestId("flow-copied")).toHaveAttribute("data-state", "doing");
  expect((await admin.request.post(`/api/scan-queue/${rid}/prompt`)).ok()).toBeTruthy();
  await expect(row.getByTestId("flow-copied")).toHaveAttribute("data-state", "done");

  const text = JSON.stringify({
    khach: name,
    chi_so: [{ ma: "WEB-POSTS", gia_tri: 7 }],
    nhan_dinh: "NHANDINH-XYZ",
    van_de: [{ van_de: "Website mới có 7 bài", giai_phap: "Viết bài đều mỗi tuần" }],
    can_sale_xac_nhan: ["XACNHAN-XYZ"],
  });
  const saved = await admin.request.post(`/api/scan-queue/${rid}/result`, { data: { text } });
  expect(saved.ok(), await saved.text()).toBeTruthy();
  expect((await admin.request.post("/api/scan-queue/alert", { data: { kind: "limit", note: "GIOIHAN-XYZ" } })).ok()).toBeTruthy();
  await admin.reload();
  await expect(row.getByTestId("flow-pasted")).toHaveAttribute("data-state", "done");
  await expect(row.getByTestId("flow-scored")).toHaveAttribute("data-state", "done");
  await expect(row.getByTestId("flow-warnings")).toContainText("Claude chưa trả");
  await expect(admin.getByTestId("flow-alerts")).toContainText("GIOIHAN-XYZ");
  await row.getByTestId("flow-raw").click();
  await expect(row.getByTestId("flow-raw-text")).toContainText("Website mới có 7 bài");
  if (process.env.FLOW_SHOT) await admin.screenshot({ path: process.env.FLOW_SHOT, fullPage: true });

  const html = await (await admin.request.get(`/present/${id}`)).text();
  expect(html).toContain("Website mới có 7 bài");
  for (const s of ["NHANDINH-XYZ", "XACNHAN-XYZ"]) expect(html).not.toContain(s);
  await admin.context().close();
});
