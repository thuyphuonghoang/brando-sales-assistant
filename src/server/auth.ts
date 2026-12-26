import "server-only";
// Xác thực phía server bằng Firebase session cookie (tên "__session" — tên cookie duy nhất
// Firebase App Hosting / Hosting chuyển tiếp tới backend).
import { cache } from "react";
import { cookies } from "next/headers";
import { appConfig } from "@/lib/config";
import { clientTeam } from "@/lib/client-team";
import { isApproved, type AppUser, type Client, type Role, type ServiceTeam } from "@/lib/types";
import { adminAuth, adminDb } from "./firebase-admin";
import { sendMail } from "./mail";

export const SESSION_COOKIE = "__session";
export const SESSION_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000; // 14 ngày, mức tối đa Firebase cho phép

export class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

/**
 * User của session hiện tại — kể cả tài khoản đang chờ duyệt (để hiện màn hình "Chờ duyệt").
 * Dùng requireUser() cho mọi thao tác nghiệp vụ: hàm đó từ chối tài khoản chưa duyệt.
 */
export const getSessionUser = cache(async function getSessionUser(): Promise<AppUser | null> {
  const jar = await cookies();
  const cookie = jar.get(SESSION_COOKIE)?.value;
  if (!cookie) return null;
  try {
    // Không kiểm tra thu hồi token (checkRevoked) ở mỗi request: việc đó gọi thêm Firebase Auth qua mạng mỗi lần
    // mở trang / gọi API và làm đăng nhập, chuyển trang chậm. Khoá tài khoản đã đi qua cờ users/{uid}.active
    // (đọc ngay bên dưới), nên tài khoản bị khoá vẫn bị chặn ngay ở request tiếp theo.
    const decoded = await adminAuth().verifySessionCookie(cookie, false);
    if (!decoded.email_verified || !decoded.email) return null;
    const snap = await adminDb().collection("users").doc(decoded.uid).get();
    if (!snap.exists) return null;
    const user = snap.data() as AppUser;
    if (!user.active) return null;
    return user;
  } catch {
    return null;
  }
});

export async function requireUser(roles?: Role[]): Promise<AppUser> {
  const user = await getSessionUser();
  if (!user) throw new HttpError(401, "Chưa đăng nhập hoặc phiên đã hết hạn");
  if (!isApproved(user)) throw new HttpError(403, "Tài khoản đang chờ admin duyệt");
  if (roles && !roles.includes(user.role)) throw new HttpError(403, "Bạn không có quyền thực hiện thao tác này");
  return user;
}

export function canAccessClient(user: AppUser, client: Pick<Client, "ownerId" | "collaboratorIds" | "teamId">) {
  return (
    user.role === "admin" ||
    client.ownerId === user.uid ||
    (client.collaboratorIds ?? []).includes(user.uid) ||
    (user.role === "lead" && client.teamId === user.teamId)
  );
}

export async function loadClientFor(user: AppUser, clientId: string): Promise<Client> {
  const snap = await adminDb().collection("clients").doc(clientId).get();
  if (!snap.exists) throw new HttpError(404, "Không tìm thấy khách hàng");
  const client = { ...(snap.data() as Client), id: snap.id };
  if (!canAccessClient(user, client)) throw new HttpError(403, "Bạn không phụ trách khách hàng này");
  return client;
}

/** Team dịch vụ của khách (theo người phụ trách), không phải của người đang thao tác. */
export async function loadClientTeam(client: Client, user: AppUser): Promise<ServiceTeam> {
  if (client.ownerId === user.uid) return clientTeam(client, user, user);
  const owner = (await adminDb().collection("users").doc(client.ownerId).get()).data() as AppUser | undefined;
  return clientTeam(client, owner, user);
}

export function adminEmails(): string[] {
  return (process.env.ADMIN_EMAILS || "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Tạo / cập nhật hồ sơ user khi đăng nhập. Mọi email Google đã xác minh đều đăng nhập được,
 * nhưng tài khoản mới ở trạng thái chờ duyệt (approved: false) cho tới khi admin duyệt —
 * trừ email trong ADMIN_EMAILS (được duyệt sẵn với vai trò admin).
 */
export async function upsertUserFromToken(decoded: {
  uid: string;
  email?: string;
  name?: string;
  picture?: string;
}): Promise<AppUser> {
  const ref = adminDb().collection("users").doc(decoded.uid);
  const snap = await ref.get();
  if (snap.exists) {
    const u = snap.data() as AppUser;
    const patch = { displayName: decoded.name || u.displayName, photoURL: decoded.picture ?? u.photoURL ?? null };
    // Chỉ ghi khi tên / ảnh thật sự đổi: bớt một lượt ghi Firestore ở mỗi lần đăng nhập.
    if (patch.displayName !== u.displayName || patch.photoURL !== (u.photoURL ?? null)) await ref.update(patch);
    return { ...u, ...patch };
  }
  const email = (decoded.email || "").toLowerCase();
  const isAdmin = adminEmails().includes(email);
  const user: AppUser = {
    uid: decoded.uid,
    email,
    displayName: decoded.name || email.split("@")[0],
    photoURL: decoded.picture ?? null,
    role: isAdmin ? "admin" : "sales",
    teamId: "default",
    active: true,
    approved: isAdmin,
    createdAt: Date.now(),
  };
  await ref.set(user);
  if (!isAdmin) await notifyAdminsOfSignup(user).catch(() => undefined);
  return user;
}

/** Báo cho admin và trưởng nhóm biết có tài khoản mới cần duyệt (qua collection "mail"). */
async function notifyAdminsOfSignup(user: AppUser) {
  const snap = await adminDb().collection("users").where("role", "in", ["admin", "lead"]).get();
  const to = snap.docs
    .map((d) => d.data() as AppUser)
    .filter((u) => u.active && isApproved(u))
    .map((u) => u.email);
  await sendMail(
    to,
    `Tài khoản mới chờ duyệt: ${user.email}`,
    [`${user.displayName} (${user.email}) vừa đăng nhập BRANDO Sales Assistant và đang chờ duyệt.`],
    "/admin",
  );
}

export { appConfig };
