"use client";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { canLeadReview } from "@/lib/approval";
import { isApproved, SERVICE_TEAM_LABELS, SERVICE_TEAMS, type AppUser, type Role, type ServiceTeam } from "@/lib/types";
import { useCatalog, useUsers } from "@/hooks/firestore";
import { useAuth } from "@/components/auth-provider";
import { PageHeader } from "@/components/page-header";
import { UsageCard } from "@/components/admin/usage-card";
import { HandbookCard } from "@/components/admin/handbook-card";
import { ScanPlatformsCard } from "@/components/scan/scan-alerts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

export default function AdminPage() {
  const { user } = useAuth();
  const users = useUsers();

  if (user?.role !== "admin" && user?.role !== "lead") {
    return <p className="text-sm text-destructive">Chỉ admin hoặc trưởng nhóm được truy cập trang này.</p>;
  }
  const isAdmin = user.role === "admin";

  const patch = patchUser;

  const pending = users.filter((u) => u.active && !isApproved(u) && canLeadReview(user, u)).sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  const approve = async (u: AppUser) => {
    if (await patch(u, { approved: true, active: true })) toast.success(`Đã duyệt ${u.email}`);
  };
  const reject = async (u: AppUser) => {
    if (await patch(u, { active: false })) toast.success(`Đã từ chối ${u.email}`);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={isAdmin ? "Quản trị" : "Duyệt tài khoản"}
        description={
          isAdmin
            ? "Duyệt tài khoản, phân quyền người dùng và đồng bộ dữ liệu từ Google Sheets."
            : "Duyệt tài khoản mới của team bạn. Người được duyệt vào nhóm của bạn với vai trò Sales."
        }
      />

      <Card className={pending.length > 0 ? "ring-2 ring-primary/40" : undefined} data-testid="pending-users">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Tài khoản chờ duyệt
            {pending.length > 0 && <Badge>{pending.length}</Badge>}
          </CardTitle>
          <CardDescription>
            {isAdmin
              ? "Bất kỳ email Google nào cũng đăng nhập được, nhưng chỉ dùng được ứng dụng sau khi admin hoặc trưởng nhóm duyệt. Kiểm tra vai trò và nhóm trong bảng Người dùng sau khi duyệt."
              : "Chỉ hiện tài khoản chờ duyệt của team bạn hoặc chưa chọn team. Từ chối nếu bạn không biết người này."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {pending.length === 0 ? (
            <p className="text-sm text-muted-foreground">Không có tài khoản nào đang chờ duyệt.</p>
          ) : (
            <ul className="divide-y">
              {pending.map((u) => (
                <li key={u.uid} className="flex flex-wrap items-center gap-3 py-3" data-testid="pending-user">
                  <div className="min-w-0 flex-1">
                    <div className="font-medium">{u.displayName}</div>
                    <div className="truncate text-sm text-muted-foreground">
                      {u.email}
                      {u.createdAt ? ` · đăng nhập lần đầu ${new Date(u.createdAt).toLocaleString("vi-VN")}` : ""}
                      {` · ${u.serviceTeam ? SERVICE_TEAM_LABELS[u.serviceTeam] : "chưa chọn team"}`}
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="outline" onClick={() => reject(u)}>
                      Từ chối
                    </Button>
                    <Button onClick={() => approve(u)}>Duyệt</Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {isAdmin && <AdminSections />}
    </div>
  );
}

/** Phần chỉ admin thấy: dịch vụ tính phí, đồng bộ Google Sheets, bảng người dùng. */
function AdminSections() {
  const { user } = useAuth();
  const users = useUsers();
  const catalog = useCatalog();
  const xCatalog = useCatalog("x");
  const [busy, setBusy] = useState(false);
  if (!user) return null;

  const sync = async () => {
    setBusy(true);
    try {
      const r = await api<{ prices: number; rules: number; industries: number; stats: number; packages: number; criteria: number; xPackages: number; xCriteria: number; xCases: number; errors: string[] }>("/api/admin/sync", "POST");
      toast.success(
        `Đã đồng bộ: ${r.prices} dịch vụ, Agency ${r.packages} gói / ${r.criteria} tiêu chí, Team X ${r.xPackages} gói / ${r.xCriteria} tiêu chí / ${r.xCases} case, ${r.rules} quy tắc, ${r.industries} ngành, ${r.stats} số liệu`,
      );
      r.errors.forEach((e) => toast.warning(e));
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const approve = async (u: AppUser) => {
    if (await patchUser(u, { approved: true, active: true })) toast.success(`Đã duyệt ${u.email}`);
  };
  const patch = patchUser;

  return (
    <>
      <ScanPlatformsCard />

      <UsageCard />

      <HandbookCard />

      <Card>
        <CardHeader>
          <CardTitle>Dữ liệu từ Google Sheets</CardTitle>
          <CardDescription>
            Bảng giá, quy tắc gợi ý, checklist ngành và thư viện số liệu được cache vào Firestore. Sửa Sheet xong bấm “Đồng bộ lại”.
            Báo giá cũ không bị ảnh hưởng (đã lưu snapshot giá).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>
            {catalog.prices.length} dịch vụ · {catalog.rules.length} quy tắc · {catalog.industries.length} ngành · {catalog.stats.length} số liệu
          </p>
          <p data-testid="catalog-teams">
            Team Agency: {catalog.packages.length} gói, {catalog.cases.length} case, {catalog.criteria.length} tiêu chí · Team X: {xCatalog.packages.length} gói,{" "}
            {xCatalog.cases.length} case, {xCatalog.criteria.length} tiêu chí
          </p>
          <p className="text-muted-foreground">
            Lần đồng bộ cuối: {catalog.syncedAt ? new Date(catalog.syncedAt).toLocaleString("vi-VN") : "chưa đồng bộ"}
          </p>
          <Button onClick={sync} disabled={busy} data-testid="sync-sheets">
            {busy ? "Đang đồng bộ…" : "Đồng bộ lại"}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Người dùng</CardTitle>
          <CardDescription>
            Người dùng tự xuất hiện sau lần đăng nhập đầu tiên (mặc định vai trò Sales, chờ duyệt). Tắt “Hoạt động” để khoá tài khoản. Bật “Người chạy” cho
            một người duy nhất chạy Hàng chờ quét trên PC văn phòng.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tên</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Vai trò</TableHead>
                <TableHead>Team</TableHead>
                <TableHead>Nhóm</TableHead>
                <TableHead>Trạng thái</TableHead>
                <TableHead title="Người duy nhất dùng PC văn phòng để chạy Claude quét các yêu cầu trong Hàng chờ">Người chạy</TableHead>
                <TableHead>Hoạt động</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.uid}>
                  <TableCell>{u.displayName}</TableCell>
                  <TableCell className="text-muted-foreground">{u.email}</TableCell>
                  <TableCell>
                    <select
                      className="h-8 rounded-lg border border-input bg-card px-2 text-sm"
                      value={u.role}
                      disabled={u.uid === user.uid}
                      onChange={(e) => patch(u, { role: e.target.value as Role })}
                    >
                      <option value="sales">Sales</option>
                      <option value="lead">Trưởng nhóm</option>
                      <option value="admin">Admin</option>
                    </select>
                  </TableCell>
                  <TableCell>
                    <select
                      className="h-8 rounded-lg border border-input bg-card px-2 text-sm"
                      aria-label={`Team của ${u.email}`}
                      value={u.serviceTeam ?? ""}
                      onChange={(e) => e.target.value && patch(u, { serviceTeam: e.target.value as ServiceTeam })}
                    >
                      <option value="">Chưa chọn</option>
                      {SERVICE_TEAMS.map((t) => (
                        <option key={t} value={t}>
                          {SERVICE_TEAM_LABELS[t]}
                        </option>
                      ))}
                    </select>
                  </TableCell>
                  <TableCell>
                    <Input
                      className="w-32"
                      defaultValue={u.teamId}
                      onBlur={(e) => e.target.value && e.target.value !== u.teamId && patch(u, { teamId: e.target.value })}
                    />
                  </TableCell>
                  <TableCell>
                    {!u.active ? (
                      <Badge variant="destructive">Đã khoá</Badge>
                    ) : isApproved(u) ? (
                      <Badge variant="secondary">Đã duyệt</Badge>
                    ) : (
                      <Button size="xs" onClick={() => approve(u)}>
                        Duyệt
                      </Button>
                    )}
                  </TableCell>
                  <TableCell>
                    <Switch
                      checked={u.runner === true}
                      aria-label={`Người chạy: ${u.email}`}
                      onCheckedChange={(v) => patch(u, { runner: !!v })}
                    />
                  </TableCell>
                  <TableCell>
                    <Switch checked={u.active} disabled={u.uid === user.uid} onCheckedChange={(v) => patch(u, { active: !!v })} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </>
  );
}

async function patchUser(u: AppUser, body: Partial<Pick<AppUser, "role" | "teamId" | "serviceTeam" | "active" | "approved" | "runner">>) {
  try {
    await api(`/api/admin/users/${u.uid}`, "PATCH", body);
    return true;
  } catch (e) {
    toast.error((e as Error).message);
    return false;
  }
}
