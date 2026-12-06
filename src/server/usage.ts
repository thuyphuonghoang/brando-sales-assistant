import "server-only";
// Bộ đếm lượt dịch vụ gắn thẻ (Firestore usage/{service}-{YYYY-MM}). Trước mỗi lần gọi: giữ chỗ lượt; nếu vượt
// lượt miễn phí thì từ chối (trừ khi admin bật biến *_ALLOW_PAID=true). Mỗi mốc cảnh báo gửi email cho admin 1 lần.
import { canSpendFree, forecast, monthKey, PAID_SERVICES, usageMessage, type PaidService, type UsageForecast, type UsageLevel } from "@/lib/usage";
import { adminEmails } from "./auth";
import { adminDb } from "./firebase-admin";
import { sendMail } from "./mail";

const docId = (id: string, now = Date.now()) => `${id}-${monthKey(now)}`;
const svc = (id: PaidService["id"]) => PAID_SERVICES.find((s) => s.id === id)!;
const allowPaid = (s: PaidService) => process.env[s.allowPaidEnv] === "true";

export interface UsageStatus extends UsageForecast {
  service: PaidService;
  allowPaid: boolean;
  message: string;
}

export async function usageStatus(id: PaidService["id"], now = Date.now()): Promise<UsageStatus> {
  const s = svc(id);
  const snap = await adminDb().collection("usage").doc(docId(id, now)).get();
  const f = forecast(Number(snap.data()?.used ?? 0), s.freePerMonth, now);
  return { ...f, service: s, allowPaid: allowPaid(s), message: usageMessage(s, f) };
}

/**
 * Giữ chỗ `units` lượt trước khi gọi dịch vụ. Trả false (không gọi) khi đã hết lượt miễn phí và chưa bật cho phép trả phí.
 * Sau khi cộng lượt, nếu chạm mốc cảnh báo mới (7 ngày / 3 ngày / hết lượt) thì gửi email cho admin.
 */
export async function reserveUnits(id: PaidService["id"], units: number): Promise<boolean> {
  const s = svc(id);
  const ref = adminDb().collection("usage").doc(docId(id));
  const result = await adminDb().runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data() ?? {};
    const used = Number(d.used ?? 0);
    if (!canSpendFree(used, units, s.freePerMonth) && !allowPaid(s)) {
      const warned: UsageLevel[] = d.warned ?? [];
      const first = !warned.includes("exhausted");
      tx.set(ref, { used, warned: first ? [...warned, "exhausted"] : warned, blockedAt: Date.now() }, { merge: true });
      return { ok: false, notify: first ? forecast(s.freePerMonth, s.freePerMonth) : null };
    }
    const f = forecast(used + units, s.freePerMonth);
    const warned: UsageLevel[] = d.warned ?? [];
    const notify = f.level !== "ok" && !warned.includes(f.level) ? f : null;
    tx.set(ref, { used: used + units, warned: notify ? [...warned, f.level] : warned, updatedAt: Date.now() }, { merge: true });
    return { ok: true, notify };
  });
  if (result.notify) await notifyAdmins(s, result.notify).catch((e) => console.error("[usage] mail", (e as Error).message));
  return result.ok;
}

async function notifyAdmins(s: PaidService, f: UsageForecast) {
  const snap = await adminDb().collection("users").where("role", "==", "admin").get();
  const to = [...new Set([...adminEmails(), ...snap.docs.map((d) => d.data()).filter((u) => u.active !== false).map((u) => String(u.email))])].filter(Boolean);
  const title = f.level === "exhausted" ? "đã hết lượt miễn phí" : `còn khoảng ${Math.max(0, Math.floor(f.daysLeft ?? 0))} ngày miễn phí`;
  await sendMail(to, `[Cảnh báo chi phí] ${s.label} ${title}`, [usageMessage(s, f), `Kiểm tra số liệu chính xác tại ${s.dashboard}`], "/admin");
}
