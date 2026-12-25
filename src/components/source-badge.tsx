import type { SourceLabel } from "@/lib/types";
import { cn } from "@/lib/utils";

const STYLES: Record<SourceLabel, string> = {
  "Thu thập": "bg-[#e8eef9] text-brand-navy-light dark:bg-[#1c2b49] dark:text-[#a9b9dd]",
  "AI nhận định": "bg-secondary text-secondary-foreground",
  "Sales nhập": "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200",
  "Claude quét": "bg-violet-100 text-violet-800 dark:bg-violet-950 dark:text-violet-200",
};

/** Nhãn nguồn bắt buộc cho mọi thông tin: Thu thập / AI nhận định / Sales nhập / Claude quét. */
export function SourceBadge({ source, className }: { source: SourceLabel; className?: string }) {
  return (
    <span className={cn("inline-flex shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium", STYLES[source], className)}>
      {source}
    </span>
  );
}
