import type { FlowQuote } from "@/lib/flow";
import type { Quote } from "@/lib/types";
import { requireUser } from "@/server/auth";
import { adminDb } from "@/server/firebase-admin";
import { handle } from "@/server/http";

export interface FlowAlert {
  id: string;
  kind: "limit" | "risk";
  platform?: string;
  note: string;
  byName: string;
  paused: boolean;
  at: number;
}

// Trang Luồng dữ liệu, phần trình duyệt không đọc trực tiếp được: báo giá mới nhất của từng khách và cảnh báo của người chạy.
export const GET = handle(async () => {
  await requireUser(["admin"]);
  const db = adminDb();
  const [quoteSnap, alertSnap] = await Promise.all([
    db.collectionGroup("quotes").select("clientId", "version", "status", "createdAt").get(),
    db.collection("scanAlerts").orderBy("at", "desc").limit(20).get(),
  ]);
  const latest = new Map<string, FlowQuote>();
  for (const d of quoteSnap.docs) {
    const { clientId, version, status, createdAt } = d.data() as Quote;
    const cur = latest.get(clientId);
    if (!cur || version > cur.version) latest.set(clientId, { clientId, version, status, createdAt });
  }
  const alerts = alertSnap.docs.map((d) => {
    const { kind, platform, note, byName, paused, at } = d.data() as Omit<FlowAlert, "id">;
    return { id: d.id, kind, platform, note, byName, paused, at };
  });
  return { quotes: [...latest.values()], alerts };
});
