"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { collection, query, where, type Query } from "firebase/firestore";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { firebase } from "@/lib/firebase/client";
import { CLIENT_STATUS_LABELS, isApproved, SERVICE_TEAM_LABELS, SERVICE_TEAMS, type Client, type ClientStatus, type ServiceTeam } from "@/lib/types";
import { reminderFor } from "@/lib/follow-up";
import { rowsToInputs, type LinkRow } from "@/lib/links";
import { STEPS } from "@/lib/assistant";
import { currentStep } from "@/lib/steps";
import { useNow } from "@/hooks/client-flow";
import { useCatalog, useQuery, useUsers } from "@/hooks/firestore";
import { useAuth } from "@/components/auth-provider";
import { LinksEditor } from "@/components/steps/links-editor";
import { PageHeader } from "@/components/page-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

/** Danh sách khách theo quyền: admin → tất cả; lead → cả nhóm; sales → mình phụ trách + được mời. */
function useVisibleClients(): { clients: Client[]; loading: boolean } {
  const { user } = useAuth();
  const db = firebase().db;
  const col = collection(db, "clients");
  const mk = (q: Query | null) => (q ? () => q : null);
  const primary: Query | null = !user
    ? null
    : user.role === "admin"
      ? col
      : user.role === "lead"
        ? query(col, where("teamId", "==", user.teamId))
        : query(col, where("ownerId", "==", user.uid));
  const secondary: Query | null = user ? query(col, where("collaboratorIds", "array-contains", user.uid)) : null;
  const a = useQuery<Client>(mk(primary), `clients-a-${user?.uid}-${user?.role}-${user?.teamId}`);
  const b = useQuery<Client>(mk(secondary), `clients-b-${user?.uid}`);
  const clients = useMemo(() => {
    const m = new Map<string, Client>();
    [...a.data, ...b.data].forEach((c) => m.set(c.id, c));
    return [...m.values()].sort((x, y) => y.updatedAt - x.updatedAt);
  }, [a.data, b.data]);
  return { clients, loading: a.loading };
}

const STATUS_VARIANT: Record<ClientStatus, "default" | "secondary" | "outline" | "destructive"> = {
  research: "outline",
  assessed: "secondary",
  meeting: "secondary",
  quoted: "default",
  won: "default",
  lost: "destructive",
};

export default function ClientsPage() {
  const { clients, loading } = useVisibleClients();
  const users = useUsers();
  const { industries } = useCatalog();
  const [industry, setIndustry] = useState("");
  const [owner, setOwner] = useState("");
  const [status, setStatus] = useState("");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const now = useNow();
  const { user } = useAuth();
  // Chỉ nhắc khách mình phụ trách; quá hẹn hoặc sắp hết hạn đứng trước.
  const due = clients
    .filter((c) => c.ownerId === user?.uid)
    .flatMap((c) => {
      const r = reminderFor(c.followUp, now);
      return r ? [{ c, r }] : [];
    })
    .sort((a, b) => Number(b.r.urgent) - Number(a.r.urgent));

  const filtered = clients.filter(
    (c) =>
      (!industry || c.industry === industry) &&
      (!owner || c.ownerId === owner) &&
      (!status || c.status === status) &&
      (!search || c.name.toLowerCase().includes(search.toLowerCase())),
  );
  const select =
    "h-9 rounded-lg border border-input bg-card px-2.5 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30";
  return (
    <div className="space-y-6">
      <PageHeader
        title="Khách hàng"
        description="Tư vấn từng khách theo 5 bước: link, kết quả, nhận định, giải pháp, báo giá."
        action={<Button size="lg" onClick={() => setOpen(true)}>+ Khách hàng mới</Button>}
      />

      {due.length > 0 && (
        <section className="rounded-xl bg-card p-4 ring-1 ring-foreground/8" data-testid="due-list">
          <h2 className="font-semibold">Khách cần liên hệ</h2>
          <ul className="divide-y text-sm">
            {due.slice(0, 8).map(({ c, r }) => (
              <li key={c.id} className="flex flex-wrap justify-between gap-2 py-2">
                <Link href={`/clients/${c.id}?step=5`} className="font-medium hover:text-primary hover:underline">
                  {c.name}
                </Link>
                <span className={r.urgent ? "text-destructive" : "text-muted-foreground"}>{r.text}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="flex flex-wrap gap-2 rounded-xl bg-card p-3 ring-1 ring-foreground/8">
        <Input className="w-full sm:w-56" placeholder="Tìm theo tên…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <select className={select} value={industry} onChange={(e) => setIndustry(e.target.value)} aria-label="Lọc ngành">
          <option value="">Mọi ngành</option>
          {industries.map((i) => (
            <option key={i.id} value={i.name}>
              {i.name}
            </option>
          ))}
        </select>
        <select className={select} value={owner} onChange={(e) => setOwner(e.target.value)} aria-label="Lọc người phụ trách">
          <option value="">Mọi người phụ trách</option>
          {users.filter(isApproved).map((u) => (
            <option key={u.uid} value={u.uid}>
              {u.displayName}
            </option>
          ))}
        </select>
        <select className={select} value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Lọc trạng thái">
          <option value="">Mọi trạng thái</option>
          {Object.entries(CLIENT_STATUS_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>

      <div className="overflow-hidden rounded-xl bg-card ring-1 ring-foreground/8">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Doanh nghiệp</TableHead>
              <TableHead className="hidden sm:table-cell">Ngành</TableHead>
              <TableHead className="hidden md:table-cell">Người phụ trách</TableHead>
              <TableHead>Trạng thái</TableHead>
              <TableHead className="hidden md:table-cell">Bước tiếp theo</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading && (
              <TableRow>
                <TableCell colSpan={5} className="text-muted-foreground">
                  Đang tải…
                </TableCell>
              </TableRow>
            )}
            {!loading && filtered.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="text-muted-foreground">
                  Chưa có khách hàng nào.
                </TableCell>
              </TableRow>
            )}
            {filtered.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <Link href={`/clients/${c.id}`} className="font-medium hover:text-primary hover:underline">
                    {c.name}
                  </Link>
                  <div className="text-xs text-muted-foreground sm:hidden">{c.industry}</div>
                </TableCell>
                <TableCell className="hidden sm:table-cell">{c.industry}</TableCell>
                <TableCell className="hidden md:table-cell">{c.ownerName}</TableCell>
                <TableCell>
                  <Badge variant={STATUS_VARIANT[c.status]}>{CLIENT_STATUS_LABELS[c.status]}</Badge>
                </TableCell>
                <TableCell className="hidden text-muted-foreground md:table-cell">
                  {c.status === "won" || c.status === "lost" ? "" : `${currentStep(c)}. ${STEPS[currentStep(c) - 1].short}`}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>

      <NewClientDialog open={open} onOpenChange={setOpen} industries={industries.map((i) => i.name)} />
    </div>
  );
}

/** Danh sách ngành trống: thử đồng bộ ngay (tự động nếu catalog chưa từng nạp; admin được ép đồng bộ lại). */
function SyncIndustriesHint() {
  const { user } = useAuth();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      if (user?.role === "admin") {
        const r = await api<{ industries: number }>("/api/admin/sync", "POST");
        if (r.industries === 0) setError("Đã đồng bộ nhưng Sheet ngành chưa có tab nào.");
      } else {
        const r = await api<{ synced: boolean }>("/api/catalog/ensure", "POST");
        if (!r.synced) setError("Dữ liệu đã được đồng bộ trước đó nhưng chưa có ngành nào.");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-1 text-xs text-amber-700">
      <p>Chưa có danh sách ngành.</p>
      <Button type="button" size="xs" variant="outline" onClick={run} disabled={busy} data-testid="sync-industries">
        {busy ? "Đang đồng bộ…" : "Đồng bộ ngay"}
      </Button>
      {error && (
        <p className="text-destructive">
          {error}
          {user?.role !== "admin" && " — nhờ admin kiểm tra cấu hình Google Sheets."}
        </p>
      )}
    </div>
  );
}

/** Giá trị của lựa chọn "Khác (tự nhập)" trong ô Ngành. */
const OTHER = "__other__";

function NewClientDialog({
  open,
  onOpenChange,
  industries,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  industries: string[];
}) {
  const router = useRouter();
  const { user } = useAuth();
  const [picked, setPicked] = useState<ServiceTeam | null>(null);
  const team = picked ?? user?.serviceTeam ?? "agency";
  const [name, setName] = useState("");
  const [industry, setIndustry] = useState("");
  const [rows, setRows] = useState<LinkRow[]>([]);
  const [otherIndustry, setOtherIndustry] = useState("");
  const [duplicate, setDuplicate] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = rows.length > 0 && rows.every((r) => r.channel);
  // Ngành chưa có trong danh sách (vd. công nghệ): sales chọn "Khác" và tự nhập (góp ý Team X).
  const finalIndustry = industry === OTHER ? otherIndustry.trim() : industry;

  const create = async (allowDuplicate: boolean) => {
    setBusy(true);
    try {
      const { id } = await api<{ id: string }>("/api/clients", "POST", { name, industry: finalIndustry, inputs: rowsToInputs(rows), allowDuplicate, scan: true, ...(user?.role === "admin" ? { serviceTeam: team } : {}) });
      setDuplicate(null);
      onOpenChange(false);
      router.push(`/clients/${id}?step=2`);
    } catch (err) {
      const msg = (err as Error).message;
      if (msg.startsWith("Đã có hồ sơ")) setDuplicate(msg);
      else toast.error(msg);
    } finally {
      setBusy(false);
    }
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void create(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Khách hàng mới</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-3">
          {user?.role === "admin" ? (
            <div className="space-y-1.5">
              <Label htmlFor="c-team">Team tư vấn *</Label>
              <select id="c-team" className="w-full rounded-md border bg-background px-2 py-2 text-sm" value={team} onChange={(e) => setPicked(e.target.value as ServiceTeam)}>
                {SERVICE_TEAMS.map((t) => (
                  <option key={t} value={t}>
                    {SERVICE_TEAM_LABELS[t]}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <p className="text-sm" data-testid="new-client-team">
              Khách của <strong>{SERVICE_TEAM_LABELS[team]}</strong>. Claude quét và chấm theo tiêu chí của team này.
            </p>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="c-name">Tên doanh nghiệp *</Label>
            <Input
              id="c-name"
              required
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setDuplicate(null);
              }}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="c-industry">Ngành *</Label>
            <select
              id="c-industry"
              required
              className="w-full rounded-md border bg-background px-2 py-2 text-sm"
              value={industry}
              onChange={(e) => setIndustry(e.target.value)}
            >
              <option value="">Chọn ngành…</option>
              {industries.map((i) => (
                <option key={i} value={i}>
                  {i}
                </option>
              ))}
              <option value={OTHER}>Khác (tự nhập)…</option>
            </select>
            {industry === OTHER && (
              <Input
                aria-label="Tên ngành tự nhập"
                data-testid="c-industry-other"
                placeholder="Nhập tên ngành, vd. Công nghệ"
                required
                maxLength={200}
                value={otherIndustry}
                onChange={(e) => setOtherIndustry(e.target.value)}
              />
            )}
            {industries.length === 0 && <SyncIndustriesHint />}
          </div>
          <LinksEditor
            rows={rows}
            team={team}
            onChange={(r) => {
              setRows(r);
              setDuplicate(null);
            }}
          />
          {duplicate && (
            <div role="alert" className="space-y-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900" data-testid="duplicate-warning">
              <p>{duplicate}</p>
              <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => create(true)} data-testid="create-anyway">
                Vẫn tạo hồ sơ
              </Button>
            </div>
          )}
          <Button type="submit" className="w-full" disabled={busy || !name || !finalIndustry || !ready}>
            {busy ? "Đang lưu…" : "Tạo hồ sơ và gửi Claude quét"}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
