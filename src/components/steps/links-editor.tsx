"use client";
import { useState } from "react";
import { CHANNELS, channelLabel, parseLinks, type ChannelKey, type LinkRow } from "@/lib/links";
import { TEAM_LINKS } from "@/lib/scan-guide";
import type { ClientInputs, ServiceTeam } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

export const inputsToRows = (i: ClientInputs): LinkRow[] => CHANNELS.filter((c) => i[c.key]).map((c) => ({ value: i[c.key]!, channel: c.key }));

/** Một ô dán nhiều link; app tự nhận kênh, link lạ thì sale chọn. */
export function LinksEditor({ rows, team, onChange }: { rows: LinkRow[]; team: ServiceTeam; onChange: (rows: LinkRow[]) => void }) {
  const [text, setText] = useState("");
  const used = new Set(rows.map((r) => r.channel));
  const missing = TEAM_LINKS[team].need.filter((k) => !used.has(k)).map(channelLabel);

  const add = (value: string) => {
    const known = new Set(rows.map((r) => r.value));
    const fresh = parseLinks(value).filter((r) => !known.has(r.value));
    if (!fresh.length) return false;
    onChange([...rows, ...fresh.map((r) => (r.channel && used.has(r.channel) ? { ...r, channel: null } : r))]);
    return true;
  };
  const commit = () => {
    if (add(text)) setText("");
  };

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="links-input">Dán link của khách</Label>
        <Textarea
          id="links-input"
          data-testid="links-input"
          rows={3}
          value={text}
          placeholder={TEAM_LINKS[team].placeholder}
          onChange={(e) => setText(e.target.value)}
          onPaste={(e) => {
            if (!text.trim() && add(e.clipboardData.getData("text"))) e.preventDefault();
          }}
          onBlur={commit}
        />
      </div>
      {rows.length > 0 && (
        <ul className="divide-y rounded-lg border" data-testid="link-rows">
          {rows.map((r, i) => (
            <li key={r.value} className="flex flex-wrap items-center gap-2 px-3 py-2 text-sm">
              <select
                aria-label={`Kênh của ${r.value}`}
                className={`w-36 rounded-md border bg-background px-2 py-1 text-sm ${r.channel ? "" : "border-destructive"}`}
                value={r.channel ?? ""}
                onChange={(e) => onChange(rows.map((x, j) => (j === i ? { ...x, channel: (e.target.value || null) as ChannelKey | null } : x)))}
              >
                <option value="">Chọn kênh…</option>
                {CHANNELS.map((c) => (
                  <option key={c.key} value={c.key} disabled={used.has(c.key) && r.channel !== c.key}>
                    {c.label}
                  </option>
                ))}
              </select>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{r.value}</span>
              <Button type="button" size="xs" variant="ghost" onClick={() => onChange(rows.filter((_, j) => j !== i))}>
                Bỏ
              </Button>
            </li>
          ))}
        </ul>
      )}
      {rows.some((r) => !r.channel) && <p className="text-xs text-destructive">Chọn kênh cho link app chưa nhận ra, hoặc bỏ link đó.</p>}
      {rows.length > 0 && missing.length > 0 && (
        <p className="text-xs text-muted-foreground" data-testid="missing-links">Chưa có link {missing.join(", ")}. Khách không có thì bỏ qua, Claude sẽ tự tìm theo tên.</p>
      )}
    </div>
  );
}
