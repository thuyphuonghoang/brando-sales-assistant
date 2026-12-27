"use client";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { collection } from "firebase/firestore";
import { CheckIcon, CircleIcon, LoaderIcon, TriangleAlertIcon } from "lucide-react";
import { api } from "@/lib/api";
import { clientTeam } from "@/lib/client-team";
import { firebase } from "@/lib/firebase/client";
import { buildFlowRow, latestScans, pickedByClaude, platformLabel, sortFlow, type FlowQuote, type FlowRow, type FlowStep, type FlowStepState } from "@/lib/flow";
import { runnerHealth, type RunnerHealth } from "@/lib/runner";
import { evaluateCriteria } from "@/lib/standard";
import { SERVICE_TEAM_LABELS, type Client, type RunnerState } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useNow } from "@/hooks/client-flow";
import { useCatalog, useDoc, useQuery, useUsers } from "@/hooks/firestore";
import { useFlowQueue, useOpenQueue, useScanConfig } from "@/hooks/scan-queue";
import type { FlowAlert } from "@/app/api/admin/flow/route";
import { useAuth } from "@/components/auth-provider";
import { PageHeader } from "@/components/page-header";
import { when } from "@/components/scan/scan-status";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

type Extra = { quotes: FlowQuote[]; alerts: FlowAlert[] };

/** Luồng dữ liệu: admin thấy từng khách đang ở bước nào, từ lúc sale gửi yêu cầu tới báo giá, và chỗ nào cần xem. */
export default function FlowPage() {
  const { user } = useAuth();
  if (!user) return null;
  if (user.role !== "admin") return <p className="text-sm text-destructive">Chỉ admin được truy cập trang này.</p>;
  return <FlowBoard />;
}

function FlowBoard() {
  const clients = useQuery<Client>(() => collection(firebase().db, "clients"), "clients:flow");
  const queue = useFlowQueue();
  const users = useUsers();
  const agency = useCatalog("agency").criteria;
  const x = useCatalog("x").criteria;
  const [extra, setExtra] = useState<Extra | null>(null);
  const [extraError, setExtraError] = useState<string | null>(null);
  const now = useNow(15_000);
  const [onlyWarn, setOnlyWarn] = useState(false);

  const load = useCallback(
    () =>
      api<Extra>("/api/admin/flow", "GET").then(
        (r) => {
          setExtra(r);
          setExtraError(null);
        },
        (e: Error) => setExtraError(e.message),
      ),
    [],
  );
  // Báo giá và cảnh báo của người chạy không có kênh realtime, nên tải lại mỗi phút.
  useEffect(() => {
    void load();
    const t = setInterval(load, 60_000);
    return () => clearInterval(t);
  }, [load]);

  const rows = useMemo(() => {
    const scans = latestScans(queue.data);
    const owners = new Map(users.map((u) => [u.uid, u]));
    const quotes = new Map((extra?.quotes ?? []).map((q) => [q.clientId, q]));
    const busy = queue.data.some((r) => r.status === "running");
    return sortFlow(
      clients.data.map((client) => {
        const team = clientTeam(client, owners.get(client.ownerId));
        return buildFlowRow({
          client,
          team,
          request: scans.get(client.id) ?? null,
          results: evaluateCriteria(team === "x" ? x : agency, client),
          quote: quotes.get(client.id) ?? null,
          busy,
          now,
        });
      }),
    );
  }, [clients.data, queue.data, users, extra, agency, x, now]);

  const loading = clients.loading || queue.loading;
  const error = clients.error ?? queue.error ?? extraError;
  const warned = rows.filter((r) => r.warnings.length > 0);
  const shown = onlyWarn ? warned : rows;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Luồng dữ liệu"
        description="Mỗi khách đang ở bước nào, từ lúc sale gửi yêu cầu tới báo giá. Khách cần xem nằm trên cùng."
      />
      {error && <p className="text-sm text-destructive">Chưa tải đủ dữ liệu: {error}</p>}

      <RunnerCard />

      <Card data-testid="flow-alerts">
        <CardHeader>
          <CardTitle>Người chạy báo</CardTitle>
          <CardDescription>
            20 lần báo gần nhất. Nền tảng tạm ngừng thì bật lại ở{" "}
            <Link className="underline" href="/admin">
              Quản trị
            </Link>
            .
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!extra ? (
            <p className="text-sm text-muted-foreground">{extraError ? "Không tải được." : "Đang tải…"}</p>
          ) : extra.alerts.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có báo cáo nào.</p>
          ) : (
            <ul className="max-h-56 divide-y overflow-y-auto text-sm">
              {extra.alerts.map((a) => (
                <li key={a.id} className="space-y-0.5 py-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant={a.kind === "risk" ? "destructive" : "secondary"}>{a.kind === "risk" ? "Rủi ro" : "Sắp chạm giới hạn"}</Badge>
                    {a.platform && <span className="font-medium">{platformLabel(a.platform)}</span>}
                    {a.paused && <span>đã tạm ngừng lúc báo</span>}
                    <span className="text-xs text-muted-foreground">
                      {a.byName}, {when(a.at)}
                    </span>
                  </div>
                  {a.note && <p className="text-muted-foreground">{a.note}</p>}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Khách ({shown.length})</CardTitle>
          <CardDescription>
            Claude trên PC tự nhận yêu cầu, quét rồi gửi kết quả về app. Sale kiểm đúng thương hiệu xong thì điểm chấm mới được dùng.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant={onlyWarn ? "outline" : "default"} aria-pressed={!onlyWarn} onClick={() => setOnlyWarn(false)}>
              Tất cả ({rows.length})
            </Button>
            <Button size="sm" variant={onlyWarn ? "default" : "outline"} aria-pressed={onlyWarn} onClick={() => setOnlyWarn(true)} data-testid="flow-only-warn">
              Cần xem ({warned.length})
            </Button>
          </div>
          {loading ? (
            <p className="text-sm text-muted-foreground">Đang tải…</p>
          ) : shown.length === 0 ? (
            <p className="text-sm text-muted-foreground">{onlyWarn ? "Không có khách nào cần xem." : "Chưa có khách hàng nào."}</p>
          ) : (
            <ul className="divide-y">
              {shown.map((r) => (
                <FlowItem key={r.client.id} row={r} />
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

const HEALTH: Record<RunnerHealth, { title: string; hint: string; dot: string }> = {
  never: {
    title: "Chưa kết nối",
    hint: "Claude trên PC chưa xem Hàng chờ lần nào. Mở trang Claude trên PC, làm theo phần cài đặt một lần.",
    dot: "bg-muted-foreground/40",
  },
  paused: { title: "Đang tạm dừng", hint: "Admin đang tạm dừng. Cho chạy lại ở trang Claude trên PC.", dot: "bg-muted-foreground/40" },
  working: { title: "Đang kết nối, đang quét", hint: "Làm xong yêu cầu này, 1 phút sau Claude xem Hàng chờ tiếp.", dot: "bg-emerald-500" },
  ok: { title: "Đang kết nối", hint: "Claude xem Hàng chờ 5 phút một lần.", dot: "bg-emerald-500" },
  silent: {
    title: "Đã ngừng",
    hint: "Quá 15 phút Claude chưa xem Hàng chờ. Kiểm tra PC công ty còn bật, Claude Desktop và Chrome còn mở.",
    dot: "bg-destructive",
  },
};

/** Claude trên PC công ty còn giao tiếp với app không, dựa vào lần cuối nó xem Hàng chờ. */
function RunnerCard() {
  const { data: state, loading, error } = useDoc<RunnerState>("config/runner");
  const { runnerPaused } = useScanConfig();
  const { data: open } = useOpenQueue();
  const now = useNow(15_000);
  // Yêu cầu người chạy nhận tay không chứng tỏ Claude trên PC đang chạy.
  const current = open.find((r) => r.status === "running" && pickedByClaude(r));
  const health = runnerHealth(state, now, !!runnerPaused, !!current);
  const h = HEALTH[health];
  const facts: [string, string][] = [
    ["Lần cuối xem Hàng chờ", when(state?.lastCheckAt) || "Chưa có"],
    ["Lần cuối xong việc", when(state?.lastDoneAt) || "Chưa có"],
    ["Đang làm", current ? `${current.clientName}, từ ${when(current.startedAt)}` : "Không có"],
    ["Yêu cầu đang chờ", String(open.filter((r) => r.status === "waiting").length)],
  ];
  return (
    <Card data-testid="flow-runner" data-health={loading || error ? undefined : health}>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          {!loading && !error && <span className={cn("size-2.5 shrink-0 rounded-full", h.dot)} aria-hidden />}
          Claude trên PC: {error ? "Không đọc được trạng thái" : loading ? "Đang tải…" : h.title}
        </CardTitle>
        {!loading && !error && <CardDescription>{h.hint}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-3">
        <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4">
          {facts.map(([k, v]) => (
            <div key={k}>
              <dt className="text-xs text-muted-foreground">{k}</dt>
              <dd className="font-medium">{loading ? "…" : v}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap gap-2">
          <Link href="/runner" className={buttonVariants({ size: "sm", variant: "outline" })}>
            Mở trang Claude trên PC
          </Link>
          <Link href="/queue" className={buttonVariants({ size: "sm", variant: "outline" })}>
            Mở Hàng chờ
          </Link>
        </div>
      </CardContent>
    </Card>
  );
}

const STEP_STYLE: Record<FlowStepState, { box: string; icon: React.ReactNode; text: string }> = {
  done: { box: "bg-muted/50", icon: <CheckIcon className="size-4 shrink-0 text-emerald-600" />, text: "Xong" },
  doing: { box: "border-primary bg-secondary", icon: <LoaderIcon className="size-4 shrink-0 text-primary" />, text: "Đang làm" },
  todo: { box: "border-dashed text-muted-foreground", icon: <CircleIcon className="size-4 shrink-0" />, text: "Chưa tới" },
  problem: { box: "border-destructive bg-destructive/5", icon: <TriangleAlertIcon className="size-4 shrink-0 text-destructive" />, text: "Cần xem" },
};

function Step({ s }: { s: FlowStep }) {
  const st = STEP_STYLE[s.state];
  return (
    <li className={cn("min-w-0 space-y-0.5 rounded-lg border p-2 text-xs", st.box)} data-testid={`flow-${s.key}`} data-state={s.state}>
      <div className="flex items-center gap-1.5 font-medium">
        {st.icon}
        <span>{s.label}</span>
        <span className="sr-only">: {st.text}</span>
      </div>
      {s.at ? <div className="text-muted-foreground">{when(s.at)}</div> : null}
      {s.detail && <div className="break-words text-muted-foreground">{s.detail}</div>}
    </li>
  );
}

function FlowItem({ row }: { row: FlowRow }) {
  const { client, request } = row;
  const [raw, setRaw] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Khối gốc của lần quét đang dùng để chấm, không phải của yêu cầu mới còn đang chờ.
  const rid = client.scan?.requestId ?? (request?.status === "done" ? request.id : null);
  const toggleRaw = async () => {
    if (raw !== null) return setRaw(null);
    try {
      setRaw((await api<{ raw: string }>(`/api/admin/flow/${client.id}/${rid}`, "GET")).raw);
      setError(null);
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <li className="space-y-2 py-4" data-testid="flow-row">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Link href={`/clients/${client.id}`} className="font-medium hover:text-primary hover:underline">
          {client.name}
        </Link>
        <span className="text-xs text-muted-foreground">
          {client.ownerName}, {SERVICE_TEAM_LABELS[row.team]}
        </span>
        {rid && (
          <Button size="xs" variant="outline" className="ml-auto" onClick={toggleRaw} data-testid="flow-raw">
            {raw !== null ? "Ẩn khối gốc" : "Xem khối gốc"}
          </Button>
        )}
      </div>
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
        {row.steps.map((s) => (
          <Step key={s.key} s={s} />
        ))}
      </ol>
      {row.warnings.length > 0 && (
        <ul className="list-disc space-y-0.5 pl-5 text-sm text-destructive" data-testid="flow-warnings">
          {row.warnings.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      )}
      {error && <p className="text-sm text-destructive">{error}</p>}
      {raw !== null && (
        <pre className="max-h-80 overflow-auto rounded-lg bg-muted/50 p-3 text-xs whitespace-pre-wrap" data-testid="flow-raw-text">
          {raw}
        </pre>
      )}
    </li>
  );
}
