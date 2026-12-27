import type { CriterionLevel } from "@/lib/types";
import { Badge } from "@/components/ui/badge";

const LOOK: Record<CriterionLevel, string> = {
  Mạnh: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300",
  "Trung bình": "bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-300",
  Yếu: "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300",
  "Không rõ": "bg-muted text-muted-foreground",
};

/** Mức chấm: xanh là mạnh, đỏ là yếu, để không lẫn với màu cam của nút bấm. */
export function LevelBadge({ level, label }: { level: CriterionLevel; label?: string }) {
  return <Badge className={LOOK[level]}>{label ?? level}</Badge>;
}
