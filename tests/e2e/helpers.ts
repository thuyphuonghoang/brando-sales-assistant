import { expect, type Browser, type Page } from "@playwright/test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST ||= "127.0.0.1:9099";

export const PROJECT = "demo-brando";
if (!getApps().length) initializeApp({ projectId: PROJECT });
export const db = getFirestore();
export const auth = getAuth();

export const unique = (prefix: string) => `${prefix} ${Date.now().toString(36)}`;

/** Đăng nhập bằng form "Đăng nhập thử" (chỉ hiện khi chạy emulator), không chờ vào app. */
export async function submitLogin(page: Page, email: string, name: string) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Tên hiển thị").fill(name);
  await page.getByRole("button", { name: "Đăng nhập thử" }).click();
  await page.waitForURL("**/clients", { timeout: 30_000 });
}

/** Duyệt tài khoản trực tiếp bằng Admin SDK (thay cho thao tác của admin). */
export async function approveByEmail(email: string) {
  const snap = await db.collection("users").where("email", "==", email.toLowerCase()).get();
  await Promise.all(snap.docs.map((d) => d.ref.update({ approved: true, active: true })));
}

/**
 * Đăng nhập; tài khoản mới (chờ duyệt) được duyệt tự động để vào app. Tài khoản chưa chọn team thì chọn `team`
 * (mặc định Team Agency) ở màn "Bạn thuộc team nào?".
 */
export async function login(page: Page, email: string, name: string, team: "agency" | "x" = "agency") {
  await submitLogin(page, email, name);
  const user = page.getByTestId("current-user");
  const pending = page.getByTestId("pending-approval");
  await expect(user.or(pending)).toBeVisible({ timeout: 30_000 });
  if (await pending.isVisible()) await approveByEmail(email);
  await expect(user).toHaveText(name, { timeout: 30_000 });
  const chooser = page.getByTestId("choose-team");
  const teamLabel = page.getByTestId("current-team");
  await expect(chooser.or(teamLabel)).toBeVisible({ timeout: 30_000 });
  if (await chooser.isVisible()) {
    await page.getByTestId(`choose-team-${team}`).click();
    await expect(chooser).toHaveCount(0, { timeout: 15_000 });
  }
}

export async function newUserPage(browser: Browser, email: string, name: string) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await login(page, email, name);
  return page;
}

export async function syncAsAdmin(browser: Browser) {
  const page = await newUserPage(browser, "admin@brando.vn", "Quản Trị");
  const res = await page.request.post("/api/admin/sync");
  expect(res.ok(), await res.text()).toBeTruthy();
  await page.context().close();
}

export async function createClient(page: Page, name: string, industry = "F&B") {
  const res = await page.request.post("/api/clients", {
    // Link Maps riêng cho mỗi hồ sơ: app chặn hồ sơ trùng tên hoặc trùng link Google Maps.
    data: { name, industry, inputs: { mapsUrl: `https://maps.google.com/?q=${encodeURIComponent(name)}` } },
  });
  expect(res.ok(), await res.text()).toBeTruthy();
  return ((await res.json()) as { id: string }).id;
}

export async function researchAndAssess(page: Page, id: string) {
  const r1 = await page.request.post(`/api/clients/${id}/research`);
  expect(r1.ok(), await r1.text()).toBeTruthy();
  const r2 = await page.request.post(`/api/clients/${id}/assessment`);
  expect(r2.ok(), await r2.text()).toBeTruthy();
}

export async function uidOf(email: string) {
  return (await auth.getUserByEmail(email)).uid;
}
