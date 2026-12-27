import { SCAN_STATUS_LABELS, type ScanStatus } from "@/lib/types";
import { Badge } from "@/components/ui/badge";

const VARIANT: Record<ScanStatus, "default" | "secondary" | "destructive" | "outline"> = {
  waiting: "outline",
  running: "default",
  review: "default",
  done: "secondary",
  failed: "destructive",
  cancelled: "outline",
};

export function ScanStatusBadge({ status }: { status: ScanStatus }) {
  return (
    <Badge variant={VARIANT[status]} data-testid="scan-status">
      {SCAN_STATUS_LABELS[status]}
    </Badge>
  );
}

export const when = (t?: number | null) => (t ? new Date(t).toLocaleString("vi-VN") : "");
