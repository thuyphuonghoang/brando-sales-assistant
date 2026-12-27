"use client";
// Thẻ "Cẩm nang bán hàng" ở trang Quản trị: admin dán link Google Docs (SOP) để trợ lý dùng khi trả lời sale.
// Thêm SOP mới không cần sửa code: dán link, chọn team, bấm Thêm. Sửa tài liệu xong bấm "Đọc lại".
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

type Team = "all" | "agency" | "x";
interface Item {
  id: string;
  title: string;
  team: Team;
  sections: number;
  chars: number;
  skipped: string[];
  syncedAt: number;
}
const TEAM_LABEL: Record<Team, string> = { all: "Cả hai team", agency: "Team Agency", x: "Team X" };
const docUrl = (id: string) => `https://docs.google.com/document/d/${id}/edit`;

export function HandbookCard() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [account, setAccount] = useState<string | null>(null);
  const [url, setUrl] = useState("");
  const [team, setTeam] = useState<Team>("all");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    api<{ items: Item[]; serviceAccount: string | null }>("/api/admin/handbook", "GET").then(
      (r) => {
        setItems(r.items);
        setAccount(r.serviceAccount);
      },
      (e: Error) => toast.error(e.message),
    );
  }, []);
  useEffect(load, [load]);

  const add = async (link: string, t: Team, key: string) => {
    setBusy(key);
    try {
      const r = await api<{ title: string; sections: number; skipped: string[] }>("/api/admin/handbook", "POST", { url: link, team: t });
      toast.success(`Đã đọc "${r.title}": ${r.sections} đoạn`);
      if (r.skipped.length) toast.warning(`Bỏ ${r.skipped.length} mục có thông tin nội bộ (chiết khấu, giá vốn…), trợ lý không đọc các mục này.`);
      if (key === "new") setUrl("");
      load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const remove = async (it: Item) => {
    setBusy(it.id);
    try {
      await api(`/api/admin/handbook?id=${encodeURIComponent(it.id)}`, "DELETE");
      toast.success(`Đã bỏ "${it.title}" khỏi trợ lý`);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card data-testid="handbook-card">
      <CardHeader>
        <CardTitle>Cẩm nang bán hàng cho trợ lý</CardTitle>
        <CardDescription>
          Dán link Google Docs của SOP để trợ lý dùng khi sale hỏi cách tư vấn, xử lý từ chối, quy trình. Mỗi câu hỏi, trợ lý chỉ đọc vài đoạn liên quan và
          ghi nguồn. Giá, gói, tiêu chí vẫn theo Bộ chuẩn. Mục có chữ “chiết khấu”, “giá vốn”, “hoa hồng” trong tiêu đề được bỏ qua. Sửa tài liệu xong bấm
          “Đọc lại”.
          {account && (
            <>
              {" "}
              Tài liệu cần chia sẻ quyền Xem cho <span className="font-medium text-foreground">{account}</span> (hoặc để ai có link cũng xem được).
            </>
          )}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {!items && <p className="text-muted-foreground">Đang tải…</p>}
        {items?.length === 0 && <p className="text-muted-foreground">Chưa có cẩm nang nào. Trợ lý đang chỉ trả lời theo Bộ chuẩn.</p>}
        {items?.map((it) => (
          <div key={it.id} className="flex flex-wrap items-center gap-2 rounded-lg border p-3" data-testid="handbook-item">
            <div className="min-w-0 flex-1 space-y-0.5">
              <a href={docUrl(it.id)} target="_blank" rel="noreferrer" className="font-medium hover:text-primary">
                {it.title}
              </a>
              <p className="text-xs text-muted-foreground">
                {TEAM_LABEL[it.team]} · {it.sections} đoạn · {Math.round(it.chars / 1000)} nghìn ký tự · đọc lúc {new Date(it.syncedAt).toLocaleString("vi-VN")}
                {it.skipped.length > 0 && ` · bỏ ${it.skipped.length} mục nội bộ`}
              </p>
            </div>
            <Button size="sm" variant="outline" disabled={!!busy} onClick={() => add(it.id, it.team, it.id)}>
              {busy === it.id ? "Đang đọc…" : "Đọc lại"}
            </Button>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => remove(it)}>
              Bỏ
            </Button>
          </div>
        ))}
        <form
          className="flex flex-wrap gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (url.trim()) add(url, team, "new");
          }}
        >
          <Input
            className="min-w-64 flex-1"
            placeholder="Link Google Docs, vd. https://docs.google.com/document/d/…"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            data-testid="handbook-url"
          />
          <select
            className="h-8 rounded-lg border border-input bg-card px-2 text-sm"
            aria-label="Team dùng cẩm nang"
            value={team}
            onChange={(e) => setTeam(e.target.value as Team)}
          >
            {(Object.keys(TEAM_LABEL) as Team[]).map((t) => (
              <option key={t} value={t}>
                {TEAM_LABEL[t]}
              </option>
            ))}
          </select>
          <Button type="submit" disabled={!!busy || !url.trim()} data-testid="handbook-add">
            {busy === "new" ? "Đang đọc…" : "Thêm"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
