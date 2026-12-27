"use client";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { canCancel, canRun, inLane, isOpen } from "@/lib/scan-queue";
import type { ScanLane } from "@/lib/scan-scope";
import { SERVICE_TEAM_LABELS, type ScanRequest } from "@/lib/types";
import { useOpenQueue, useRecentQueue, useReviewQueue } from "@/hooks/scan-queue";
import { useAuth } from "@/components/auth-provider";
import { PageHeader } from "@/components/page-header";
import { ScanAlertCard } from "@/components/scan/scan-alerts";
import { ScanRunPanel } from "@/components/scan/scan-run-panel";
import { ScanStatusBadge, when } from "@/components/scan/scan-status";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";

async function act(rid: string, body: Record<string, unknown>, ok: string) {
  try {
    await api(`/api/scan-queue/${rid}`, "POST", body);
    toast.success(ok);
    return true;
  } catch (e) {
    toast.error((e as Error).message);
    return false;
  }
}

const LANES: { lane: ScanLane; title: string; description: string; testId: string }[] = [
  {
    lane: "auto",
    title: "Website, Claude tự quét",
    description: "Tác vụ theo lịch trên PC văn phòng nhận lần lượt. Kết quả chờ sale kiểm rồi mới dùng để chấm điểm.",
    testId: "queue-auto",
  },
  {
    lane: "runner",
    title: "Người chạy quét",
    description: "Google Maps, Facebook, Instagram, TikTok, Booking, Agoda và câu hỏi thêm. Người chạy cố định nhận từng yêu cầu, tác vụ theo lịch không làm phần này.",
    testId: "queue-open",
  },
];

/** Hàng chờ quét, hai hàng riêng: website Claude tự quét theo lịch, và phần người chạy cố định quét trên PC văn phòng. */
export default function QueuePage() {
  const { user } = useAuth();
  const { data: open, loading } = useOpenQueue();
  const recent = useRecentQueue().filter((r) => !isOpen(r) && r.status !== "review");
  const review = useReviewQueue();
  if (!user) return null;
  const runner = canRun(user);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Hàng chờ quét"
        description={
          runner
            ? "Nhận yêu cầu trên cùng của hàng Người chạy quét, quét bằng Claude in Chrome, rồi đóng yêu cầu trước khi nhận yêu cầu tiếp theo."
            : "Yêu cầu của cả đội sale, mỗi hàng chạy lần lượt theo thứ tự gửi."
        }
      />

      {LANES.map(({ lane, title, description, testId }) => {
        const rows = inLane(open, lane);
        const running = rows.some((r) => r.status === "running");
        return (
          <Card key={lane} data-testid={testId}>
            <CardHeader>
              <CardTitle>
                {title} ({rows.length})
              </CardTitle>
              <CardDescription>{description}</CardDescription>
            </CardHeader>
            <CardContent>
              {loading ? (
                <p className="text-sm text-muted-foreground">Đang tải…</p>
              ) : rows.length === 0 ? (
                <p className="text-sm text-muted-foreground">Không có yêu cầu nào trong hàng này.</p>
              ) : (
                <ol className="divide-y">
                  {rows.map((r, i) => (
                    <QueueRow key={r.id} r={r} index={i + 1} runner={runner} canStart={runner && !running && i === 0} />
                  ))}
                </ol>
              )}
            </CardContent>
          </Card>
        );
      })}

      {review.length > 0 && (
        <Card data-testid="queue-review">
          <CardHeader>
            <CardTitle>Chờ kiểm ({review.length})</CardTitle>
            <CardDescription>Sale phụ trách mở khách, vào tab Research và bấm Dùng số này hoặc Không dùng.</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="divide-y text-sm">
              {review.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                  <ScanStatusBadge status={r.status} />
                  <Link className="font-medium underline-offset-2 hover:underline" href={`/clients/${r.clientId}`}>
                    {r.clientName}
                  </Link>
                  <span className="text-xs text-muted-foreground">
                    {r.requestedByName} · quét xong {when(r.finishedAt)}
                  </span>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      {runner && <ScanAlertCard />}

      <Card>
        <CardHeader>
          <CardTitle>Đã xong gần đây</CardTitle>
          <CardDescription>Yêu cầu đã xong, không quét được hoặc đã huỷ.</CardDescription>
        </CardHeader>
        <CardContent>
          {recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">Chưa có.</p>
          ) : (
            <ul className="divide-y text-sm">
              {recent.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                  <ScanStatusBadge status={r.status} />
                  <Link className="font-medium underline-offset-2 hover:underline" href={`/clients/${r.clientId}`}>
                    {r.clientName}
                  </Link>
                  <span className="text-muted-foreground">{r.kind === "scan" ? (r.scope === "web" ? "Quét website" : "Quét các kênh") : `Hỏi: ${r.question}`}</span>
                  <span className="text-xs text-muted-foreground">
                    {r.requestedByName} · xong {when(r.finishedAt)}
                  </span>
                  {r.status === "failed" && runner && (
                    <Button size="xs" variant="outline" onClick={() => act(r.id, { action: "requeue" }, "Đã đưa lại vào hàng chờ")}>
                      Đưa lại vào hàng
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function QueueRow({ r, index, runner, canStart }: { r: ScanRequest; index: number; runner: boolean; canStart: boolean }) {
  const { user } = useAuth();
  const [mode, setMode] = useState<"fail" | "answer" | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const mineToRun = runner && r.status === "running";

  const submit = async () => {
    if (!mode) return;
    setBusy(true);
    const ok =
      mode === "fail"
        ? await act(r.id, { action: "fail", note: text.trim() }, "Đã báo không quét được")
        : await act(r.id, { action: "answer", answer: text.trim() }, "Đã trả lời câu hỏi");
    setBusy(false);
    if (ok) {
      setMode(null);
      setText("");
    }
  };

  return (
    <li className="space-y-2 py-3" data-testid="queue-row">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="w-6 text-right font-semibold tabular-nums text-muted-foreground">{index}</span>
        <ScanStatusBadge status={r.status} />
        <Link className="font-medium underline-offset-2 hover:underline" href={`/clients/${r.clientId}`}>
          {r.clientName}
        </Link>
        <span className="text-muted-foreground">{r.kind === "scan" ? `${r.scope === "web" ? "Quét website" : "Quét các kênh"} · ${SERVICE_TEAM_LABELS[r.serviceTeam]}` : "Câu hỏi thêm"}</span>
        <span className="text-xs text-muted-foreground">
          {r.requestedByName} · gửi {when(r.createdAt)}
          {r.status === "running" && r.runnerName ? ` · ${r.runnerName} nhận ${when(r.startedAt)}` : ""}
        </span>
        <div className="ml-auto flex gap-2">
          {canStart && r.status === "waiting" && (
            <Button size="sm" onClick={() => act(r.id, { action: "start" }, "Đã nhận yêu cầu")} data-testid="queue-start">
              Nhận
            </Button>
          )}
          {mineToRun && (
            <>
              <Button size="sm" variant="outline" onClick={() => act(r.id, { action: "requeue" }, "Đã đưa lại vào hàng chờ")}>
                Đưa lại vào hàng
              </Button>
              <Button size="sm" variant="outline" onClick={() => setMode(mode === "fail" ? null : "fail")}>
                Không quét được
              </Button>
              {r.kind === "question" && (
                <Button size="sm" onClick={() => setMode(mode === "answer" ? null : "answer")}>
                  Trả lời
                </Button>
              )}
            </>
          )}
          {user && canCancel(user, r) && (
            <Button size="sm" variant="outline" onClick={() => act(r.id, { action: "cancel" }, "Đã huỷ yêu cầu")}>
              Huỷ
            </Button>
          )}
        </div>
      </div>
      {r.kind === "question" && <p className="pl-8 text-sm">{r.question}</p>}
      {mineToRun && r.kind === "scan" && (
        <div className="pl-8">
          <ScanRunPanel r={r} />
        </div>
      )}
      {mode && (
        <div className="space-y-2 pl-8">
          <Textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={mode === "fail" ? "Lý do, vd: Facebook đòi xác minh, đã dừng theo skill" : "Câu trả lời của Claude, người chạy đã kiểm"}
          />
          <Button size="sm" disabled={busy || text.trim().length < (mode === "fail" ? 3 : 1)} onClick={submit}>
            {mode === "fail" ? "Lưu lý do" : "Lưu câu trả lời"}
          </Button>
        </div>
      )}
    </li>
  );
}
