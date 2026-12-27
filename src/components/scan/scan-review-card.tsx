"use client";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import type { Client, ScanRequest } from "@/lib/types";
import { useCatalog } from "@/hooks/firestore";
import { useClientQueue } from "@/hooks/scan-queue";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { ScanStatusBadge, when } from "./scan-status";

/** Tab Research: kết quả website Claude tự quét, sale kiểm trước khi số được dùng để chấm điểm. */
export function ScanReviewCard({ client }: { client: Client }) {
  const waiting = useClientQueue(client.id).filter((r) => r.status === "review");
  return waiting.map((r) => <ReviewOne key={r.id} client={client} r={r} />);
}

function ReviewOne({ client, r }: { client: Client; r: ScanRequest }) {
  const { criteria } = useCatalog(r.serviceTeam);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const s = client.scanPending?.[r.id];
  const website = client.inputs?.website || client.place?.website;
  const label = (code: string) => criteria.find((c) => c.code === code)?.label ?? code;

  const send = async (body: { action: "approve" } | { action: "reject"; note: string }) => {
    setBusy(true);
    try {
      await api(`/api/scan-queue/${r.id}/review`, "POST", body);
      toast.success(body.action === "approve" ? "Đã dùng số này để chấm điểm" : "Đã bỏ kết quả này");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="ring-2 ring-primary/40" data-testid="scan-review">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Website Claude tự quét <ScanStatusBadge status={r.status} />
        </CardTitle>
        <CardDescription>
          Quét lúc {when(r.finishedAt)}. Mở website, xem có đúng thương hiệu và số có khớp không. Các số này chưa được dùng để chấm điểm cho tới khi bạn bấm Dùng số
          này.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {website && (
          <p className="break-all">
            <span className="text-muted-foreground">Website của khách:</span> {website}
          </p>
        )}
        {r.note && <p className="text-amber-700 dark:text-amber-400">{r.note}</p>}
        {s ? (
          <>
            <ul className="divide-y rounded-lg border" data-testid="scan-review-values">
              {Object.entries(s.values).map(([code, v]) => (
                <li key={code} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                  <span>{label(code)}</span>
                  <span className="font-medium">{v.unit ? `${v.raw} ${v.unit}` : v.raw}</span>
                </li>
              ))}
              {Object.entries(s.unknown).map(([code, why]) => (
                <li key={code} className="flex flex-wrap justify-between gap-2 px-3 py-2 text-muted-foreground">
                  <span>{label(code)}</span>
                  <span>Không đọc được ({why})</span>
                </li>
              ))}
            </ul>
            <p className="whitespace-pre-line">{s.summary}</p>
            {s.problems.length > 0 && (
              <ol className="list-decimal space-y-1 pl-5">
                {s.problems.map((p) => (
                  <li key={p.problem}>
                    <span className="font-medium">{p.problem}</span>: {p.solution}
                  </li>
                ))}
              </ol>
            )}
            {s.needsConfirm.length > 0 && (
              <ul className="list-disc space-y-1 rounded-lg border border-dashed p-3 pl-7">
                {s.needsConfirm.map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="text-muted-foreground">Không thấy kết quả của lần quét này. Ghi lý do rồi bấm Không dùng, sau đó gửi yêu cầu quét lại.</p>
        )}
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" disabled={busy || !s} onClick={() => send({ action: "approve" })} data-testid="review-approve">
            Dùng số này
          </Button>
          <Input className="w-64" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Lý do không dùng, vd: sai website" />
          <Button size="sm" variant="outline" disabled={busy || reason.trim().length < 3} onClick={() => send({ action: "reject", note: reason.trim() })} data-testid="review-reject">
            Không dùng
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
