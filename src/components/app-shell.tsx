"use client";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { HourglassIcon, LockIcon } from "lucide-react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { canRun } from "@/lib/scan-queue";
import { useAuth } from "@/components/auth-provider";
import { BrandLogo } from "@/components/brand-logo";
import { useUsers } from "@/hooks/firestore";
import { useOpenQueue } from "@/hooks/scan-queue";
import { canLeadReview } from "@/lib/approval";
import { isApproved, type AppUser, SERVICE_TEAM_HINTS, SERVICE_TEAM_LABELS, SERVICE_TEAMS, type ServiceTeam } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "./collab-widgets";
import { cn } from "@/lib/utils";

const ROLE_LABEL = { sales: "Sales", lead: "Trưởng nhóm", admin: "Admin" } as const;

export function AppShell({ children }: { children: React.ReactNode }) {
  const { user, fbUser, loading, signOut } = useAuth();
  const router = useRouter();
  const path = usePathname();

  // Có session cookie nhưng Firebase Auth phía trình duyệt đã mất → đăng nhập lại.
  useEffect(() => {
    if (!loading && !fbUser) router.replace(`/login?next=${encodeURIComponent(path)}`);
  }, [loading, fbUser, router, path]);

  // Tài khoản vừa được duyệt → tải lại layout server để hiện trang con.
  const approved = !!user && user.active && isApproved(user);
  const wasApproved = useRef(approved);
  useEffect(() => {
    if (approved && !wasApproved.current) router.refresh();
    wasApproved.current = approved;
  }, [approved, router]);

  const pendingCount = usePendingCount(approved ? user : null);
  const waitingCount = useOpenQueue().data.length;

  // Catalog trống (lần chạy đầu / emulator vừa khởi động lại) → tự đồng bộ từ Google Sheets.
  const uid = approved ? user?.uid : undefined;
  useEffect(() => {
    if (!uid) return;
    // Phiên đăng nhập có thể chưa kịp tạo/gia hạn cookie ngay lúc trang mở → thử lại một lần, lỗi phiên thì im lặng
    // (layout server sẽ đưa về trang đăng nhập nếu phiên thật sự hết hạn).
    const ensure = () => api<{ synced: boolean }>("/api/catalog/ensure", "POST");
    let cancelled = false;
    ensure()
      .catch(() => new Promise((r) => setTimeout(r, 3000)).then(ensure))
      .then((r) => !cancelled && r.synced && toast.success("Đã tự đồng bộ bảng giá, ngành và số liệu từ Google Sheets"))
      .catch((e) => {
        const msg = (e as Error).message;
        if (cancelled || /Chưa đăng nhập|phiên|chờ admin duyệt/i.test(msg)) return;
        toast.error(`Chưa đồng bộ được dữ liệu từ Google Sheets: ${msg}`);
      });
    return () => {
      cancelled = true;
    };
  }, [uid]);

  if (loading || !user) {
    return (
      <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
        <span className="size-2 animate-pulse rounded-full bg-primary" />
        Đang tải…
      </div>
    );
  }
  if (!user.active || !isApproved(user)) {
    const locked = !user.active;
    return (
      <div className="brand-hero flex flex-1 items-center justify-center p-4">
        <div
          className="w-full max-w-md space-y-5 rounded-2xl bg-card p-8 text-center shadow-2xl shadow-black/20"
          data-testid={locked ? "account-locked" : "pending-approval"}
        >
          <BrandLogo className="text-2xl" suffix="Sales" />
          <div
            className={cn(
              "mx-auto flex size-14 items-center justify-center rounded-full",
              locked ? "bg-destructive/10 text-destructive" : "bg-secondary text-primary",
            )}
          >
            {locked ? <LockIcon className="size-7" /> : <HourglassIcon className="size-7" />}
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-semibold">{locked ? "Tài khoản đã bị khoá" : "Tài khoản đang chờ duyệt"}</h1>
            <p className="text-sm text-muted-foreground">
              {locked ? (
                "Tài khoản của bạn đã bị khoá hoặc bị từ chối. Liên hệ admin BRANDO nếu cần mở lại."
              ) : (
                <>
                  Bạn đã đăng nhập bằng <span className="font-medium text-foreground">{user.email}</span>. Admin BRANDO
                  cần duyệt tài khoản trước khi bạn dùng được ứng dụng. Trang này sẽ tự mở khi được duyệt.
                </>
              )}
            </p>
          </div>
          {!locked &&
            (user.serviceTeam ? (
              <p className="text-sm" data-testid="pending-team">
                Team đã chọn: <span className="font-medium">{SERVICE_TEAM_LABELS[user.serviceTeam]}</span>
              </p>
            ) : (
              <ChooseTeam compact />
            ))}
          <Button variant="outline" onClick={signOut}>
            Đăng xuất
          </Button>
        </div>
      </div>
    );
  }

  const nav = [
    { href: "/clients", label: "Khách hàng" },
    { href: "/queue", label: "Hàng chờ" },
    ...(canRun(user) ? [{ href: "/runner", label: "Claude trên PC" }] : []),
    ...(user.role === "admin" ? [{ href: "/flow", label: "Luồng dữ liệu" }, { href: "/admin", label: "Quản trị" }] : []),
    ...(user.role === "lead" ? [{ href: "/admin", label: "Duyệt tài khoản" }] : []),
  ];

  return (
    <div className="flex flex-1 flex-col">
      <header className="brand-hero sticky top-0 z-20 text-white shadow-md shadow-brand-navy-deep/20">
        <div className="mx-auto flex h-16 max-w-7xl items-center gap-6 px-4">
          <Link href="/clients" className="text-lg">
            <BrandLogo suffix="Sales" />
          </Link>
          <nav className="flex gap-1">
            {nav.map((n) => {
              const active = path.startsWith(n.href);
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  className={cn(
                    "relative flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm text-white/75 transition-colors hover:bg-white/10 hover:text-white",
                    active && "bg-white/10 font-medium text-white",
                  )}
                >
                  {n.label}
                  {n.href === "/queue" && waitingCount > 0 && (
                    <span className="rounded-full bg-white/20 px-1.5 text-[11px] leading-5 font-semibold text-white" data-testid="queue-count">
                      {waitingCount}
                    </span>
                  )}
                  {n.href === "/admin" && pendingCount > 0 && (
                    <span
                      className="rounded-full bg-primary px-1.5 text-[11px] leading-5 font-semibold text-white"
                      data-testid="pending-count"
                    >
                      {pendingCount}
                    </span>
                  )}
                  {active && <span className="brand-gradient absolute inset-x-3 -bottom-[13px] h-0.5 rounded-full" />}
                </Link>
              );
            })}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            <div className="hidden text-right text-xs leading-tight sm:block">
              <div className="font-medium" data-testid="current-user">{user.displayName}</div>
              <div className="text-white/60">
                {ROLE_LABEL[user.role]}
                {user.serviceTeam && <span data-testid="current-team"> · {SERVICE_TEAM_LABELS[user.serviceTeam]}</span>}
              </div>
            </div>
            <UserAvatar name={user.displayName} photo={user.photoURL} className="size-9 ring-2 ring-white/20" />
            <Button variant="ghost" size="sm" className="text-white/80 hover:bg-white/10 hover:text-white" onClick={signOut}>
              Đăng xuất
            </Button>
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8">{user.serviceTeam ? children : <ChooseTeam />}</main>
      <footer className="border-t py-4 text-center text-xs text-muted-foreground">
        BRANDO Sales Assistant · Công cụ nội bộ đội kinh doanh
      </footer>
    </div>
  );
}

/** Lần đầu vào app: sales chọn team để app hiện đúng tiêu chí, case và gói. Đổi sau đó do admin làm ở /admin. */
function ChooseTeam({ compact = false }: { compact?: boolean }) {
  const [busy, setBusy] = useState<ServiceTeam | null>(null);
  const choose = async (t: ServiceTeam) => {
    setBusy(t);
    try {
      await api("/api/me/service-team", "POST", { serviceTeam: t });
      toast.success(`Đã chọn ${SERVICE_TEAM_LABELS[t]}`);
    } catch (e) {
      toast.error((e as Error).message);
      setBusy(null);
    }
  };
  return (
    <div className={cn("mx-auto max-w-2xl text-center", compact ? "space-y-3 border-t pt-4" : "space-y-6 py-8")} data-testid="choose-team">
      <div className="space-y-2">
        <h1 className={cn("font-semibold", compact ? "text-base" : "text-2xl")}>Bạn thuộc team nào?</h1>
        <p className="text-sm text-muted-foreground">
          App sẽ hiện tiêu chí chấm điểm, case và gói báo giá của team bạn chọn. Muốn đổi team sau này thì nhờ admin đổi ở trang Quản trị.
        </p>
      </div>
      <div className={cn("grid gap-4", !compact && "sm:grid-cols-2")}>
        {SERVICE_TEAMS.map((t) => (
          <button
            key={t}
            type="button"
            disabled={!!busy}
            onClick={() => choose(t)}
            className={cn("space-y-2 rounded-2xl border bg-card text-left shadow-sm", compact ? "p-4" : "p-6", "transition hover:border-primary hover:shadow-md disabled:opacity-60")}
            data-testid={`choose-team-${t}`}
          >
            <div className="text-lg font-semibold text-primary">{SERVICE_TEAM_LABELS[t]}</div>
            <p className="text-sm text-muted-foreground">{SERVICE_TEAM_HINTS[t]}</p>
            {busy === t && <p className="text-xs">Đang lưu…</p>}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Số tài khoản đang chờ duyệt (chỉ admin đọc được danh sách user). */
/** Số tài khoản chờ duyệt mà người đang đăng nhập duyệt được (admin: tất cả; trưởng nhóm: team của mình). */
function usePendingCount(me: AppUser | null) {
  const users = useUsers();
  if (!me || (me.role !== "admin" && me.role !== "lead")) return 0;
  return users.filter((u) => u.active && !isApproved(u) && canLeadReview(me, u)).length;
}
