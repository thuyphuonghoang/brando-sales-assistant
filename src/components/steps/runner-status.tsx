"use client";
import { duration } from "@/lib/flow";
import { runnerHealth } from "@/lib/runner";
import type { RunnerState } from "@/lib/types";
import { cn } from "@/lib/utils";
import { useNow } from "@/hooks/client-flow";
import { useDoc } from "@/hooks/firestore";
import { useOpenQueue, useScanConfig } from "@/hooks/scan-queue";

/** Một dòng cho cả đội biết Claude trên PC công ty còn chạy hay đã dừng. */
export function RunnerStatus({ className }: { className?: string }) {
  const state = useDoc<RunnerState>("config/runner").data;
  const { runnerPaused } = useScanConfig();
  const { data: open } = useOpenQueue();
  const now = useNow(15_000);
  const h = runnerHealth(state, now, !!runnerPaused, open.some((r) => r.status === "running"));
  const ago = state?.lastCheckAt ? duration(now - state.lastCheckAt) : "";
  const text = {
    never: "Claude trên PC chưa được bật. Người chạy vẫn làm tay được ở Hàng chờ.",
    paused: "Admin đang tạm dừng Claude trên PC.",
    working: "Claude trên PC đang làm việc.",
    ok: `Claude trên PC đang chạy, ${now - (state?.lastCheckAt ?? 0) < 60_000 ? "vừa xem Hàng chờ" : `xem Hàng chờ ${ago} trước`}.`,
    silent: `Claude trên PC đã ${ago} chưa xem Hàng chờ. Kiểm tra PC công ty.`,
  }[h];
  const good = h === "ok" || h === "working";
  return (
    <p className={cn("flex items-center gap-2 text-xs text-muted-foreground", className)} data-testid="runner-status" data-health={h}>
      <span className={cn("size-2 shrink-0 rounded-full", good ? "bg-emerald-500" : h === "silent" ? "bg-destructive" : "bg-muted-foreground/40")} />
      {text}
    </p>
  );
}
