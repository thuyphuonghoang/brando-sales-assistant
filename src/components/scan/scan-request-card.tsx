"use client";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { positionOf } from "@/lib/scan-queue";
import type { Client } from "@/lib/types";
import { useClientQueue, useOpenQueue } from "@/hooks/scan-queue";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { ScanStatusBadge, when } from "./scan-status";

/** Tab Research: sale gửi yêu cầu quét các kênh và câu hỏi thêm vào Hàng chờ, xem số thứ tự và câu trả lời. */
export function ScanRequestCard({ client }: { client: Client }) {
  const mine = useClientQueue(client.id);
  const { data: open } = useOpenQueue();
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState("");

  const lastScan = mine.find((r) => r.kind === "scan");
  const questions = mine.filter((r) => r.kind === "question");
  const scanOpen = lastScan && (lastScan.status === "waiting" || lastScan.status === "running");

  const send = async (body: { kind: "scan" } | { kind: "question"; question: string }) => {
    setBusy(true);
    try {
      await api(`/api/clients/${client.id}/scan`, "POST", body);
      toast.success(body.kind === "scan" ? "Đã gửi yêu cầu quét vào Hàng chờ" : "Đã gửi câu hỏi vào Hàng chờ");
      if (body.kind === "question") setQuestion("");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  const cancel = async (rid: string) => {
    try {
      await api(`/api/scan-queue/${rid}`, "POST", { action: "cancel" });
      toast.success("Đã huỷ yêu cầu");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const pos = (rid: string) => positionOf(open, rid);

  return (
    <Card data-testid="scan-request">
      <CardHeader>
        <CardTitle>Quét các kênh bằng Claude</CardTitle>
        <CardDescription>
          Người chạy cố định mở các kênh của khách trên PC văn phòng và đọc số liệu theo Bộ chuẩn. Yêu cầu chạy lần lượt theo thứ tự gửi, xem ở{" "}
          <Link className="underline" href="/queue">
            Hàng chờ
          </Link>
          .
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={() => send({ kind: "scan" })} disabled={busy || !!scanOpen} data-testid="request-scan">
            {lastScan ? "Gửi yêu cầu quét lại" : "Gửi yêu cầu quét"}
          </Button>
          {lastScan && (
            <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
              <ScanStatusBadge status={lastScan.status} />
              {lastScan.status === "waiting" && pos(lastScan.id) && <span data-testid="scan-position">Số thứ tự {pos(lastScan.id)}</span>}
              {lastScan.status === "running" && lastScan.runnerName && <span>{lastScan.runnerName} đang quét</span>}
              {lastScan.status === "failed" && lastScan.note && <span className="text-destructive">{lastScan.note}</span>}
              <span className="text-xs">Gửi lúc {when(lastScan.createdAt)}</span>
              {lastScan.status === "waiting" && (
                <Button size="xs" variant="outline" onClick={() => cancel(lastScan.id)}>
                  Huỷ
                </Button>
              )}
            </span>
          )}
        </div>

        <div className="space-y-2">
          <div className="font-medium">Câu hỏi thêm</div>
          {questions.length > 0 && (
            <ul className="space-y-2" data-testid="scan-questions">
              {questions.map((q) => (
                <li key={q.id} className="rounded-lg bg-muted/50 p-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{q.question}</span>
                    <ScanStatusBadge status={q.status} />
                    {q.status === "waiting" && pos(q.id) && <span className="text-xs text-muted-foreground">Số thứ tự {pos(q.id)}</span>}
                    <span className="text-xs text-muted-foreground">
                      {q.requestedByName}, {when(q.createdAt)}
                    </span>
                  </div>
                  {q.answer && <p className="mt-1 whitespace-pre-line">{q.answer}</p>}
                  {q.status === "failed" && q.note && <p className="mt-1 text-destructive">{q.note}</p>}
                </li>
              ))}
            </ul>
          )}
          <Textarea
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Vd: Fanpage có chạy quảng cáo không? Đối thủ cạnh nhà làm TikTok thế nào?"
            data-testid="scan-question-input"
          />
          <Button variant="outline" size="sm" disabled={busy || question.trim().length < 3} onClick={() => send({ kind: "question", question: question.trim() })}>
            Gửi câu hỏi
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
