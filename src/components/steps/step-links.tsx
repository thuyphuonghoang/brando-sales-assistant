"use client";
import { useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { rowsToInputs } from "@/lib/links";
import { SERVICE_TEAM_LABELS, type Client } from "@/lib/types";
import { useClientTeam } from "@/hooks/firestore";
import { useClientQueue } from "@/hooks/scan-queue";
import { isOpen } from "@/lib/scan-queue";
import { Button } from "@/components/ui/button";
import { inputsToRows, LinksEditor } from "./links-editor";
import { Panel } from "./panel";

/** Bước 1: link thương hiệu. Lưu xong thì gửi quét ngay. */
export function StepLinks({ client, go }: { client: Client; go: (n: 2) => void }) {
  const [rows, setRows] = useState(() => inputsToRows(client.inputs));
  const team = useClientTeam(client);
  const [busy, setBusy] = useState(false);
  const scanning = useClientQueue(client.id).some((r) => r.kind === "scan" && isOpen(r));
  const inputs = rowsToInputs(rows);
  const changed = JSON.stringify(inputs) !== JSON.stringify(rowsToInputs(inputsToRows(client.inputs)));
  const ready = rows.length > 0 && rows.every((r) => r.channel);

  const save = async (scan: boolean) => {
    setBusy(true);
    try {
      if (changed) await api(`/api/clients/${client.id}/inputs`, "PUT", inputs);
      if (scan) await api(`/api/clients/${client.id}/scan`, "POST", { kind: "scan" });
      toast.success(scan ? "Đã gửi Claude quét" : "Đã lưu link");
      if (scan) go(2);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Panel title="Link thương hiệu" hint="Link càng đúng thì Claude càng ít nhầm sang thương hiệu trùng tên.">
      <p className="text-sm" data-testid="links-team">
        Claude quét theo tiêu chí của <strong>{SERVICE_TEAM_LABELS[team]}</strong>.
      </p>
      <LinksEditor rows={rows} team={team} onChange={setRows} />
      <div className="flex flex-wrap items-center gap-2">
        {scanning ? (
          <>
            <Button disabled={busy || !ready || !changed} onClick={() => save(false)}>Lưu link</Button>
            <span className="text-sm text-muted-foreground">Khách đang có trong Hàng chờ quét.</span>
          </>
        ) : (
          <>
            <Button disabled={busy || !ready} onClick={() => save(true)} data-testid="save-and-scan">
              {client.scan ? "Quét lại các kênh" : "Gửi Claude quét"}
            </Button>
            {changed && (
              <Button variant="outline" disabled={busy || !ready} onClick={() => save(false)}>Chỉ lưu link</Button>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}
