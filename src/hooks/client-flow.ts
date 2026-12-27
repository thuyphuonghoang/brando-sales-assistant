"use client";
import { useEffect, useMemo, useState } from "react";
import { clientFlow } from "@/lib/client-flow";
import { needsReview } from "@/lib/solution";
import type { Client } from "@/lib/types";
import { useCatalog, useClientTeam } from "./firestore";

/** Mọi thứ 5 bước cần cho một khách, tính theo Bộ chuẩn của team khách. */
export function useClientFlow(client: Client) {
  const { criteria, cases, packages, prices, questions, team } = useCatalog(useClientTeam(client));
  return useMemo(() => {
    const flow = clientFlow(client, team, { criteria, cases, packages, prices });
    const agreed = client.business?.agreed ?? null;
    return {
      ...flow,
      team,
      criteria,
      cases,
      packages,
      prices,
      questions,
      agreed,
      solutionStale: needsReview(client.business?.solution?.basis, flow.basis),
      agreedStale: needsReview(agreed?.basis, flow.basis),
    };
  }, [criteria, cases, packages, prices, questions, team, client]);
}
export type ClientFlow = ReturnType<typeof useClientFlow>;

/** Giờ hiện tại, tự cập nhật, để tính nhắc hẹn mà không đọc Date.now() lúc render. */
export function useNow(everyMs = 30_000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(t);
  }, [everyMs]);
  return now;
}
