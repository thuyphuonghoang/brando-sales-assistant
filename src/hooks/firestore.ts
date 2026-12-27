"use client";
import { useEffect, useMemo, useState } from "react";
import {
  collection,
  doc,
  onSnapshot,
  type DocumentData,
  type Query,
} from "firebase/firestore";
import { firebase } from "@/lib/firebase/client";
import { clientTeam } from "@/lib/client-team";
import { visibleCatalog } from "@/lib/hidden-criteria";
import { isApproved, type AppUser, type CaseDef, type Client, type Criterion, type Industry, type NeedQuestion, type PriceItem, type RuleRow, type ServiceTeam, type StandardPackage, type StatItem } from "@/lib/types";
import { useAuth } from "@/components/auth-provider";

/** Lắng nghe realtime một document. `path` null → không lắng nghe. */
export function useDoc<T>(path: string | null): { data: T | null; loading: boolean; error: string | null } {
  const [state, setState] = useState<{ data: T | null; loading: boolean; error: string | null }>({
    data: null,
    loading: !!path,
    error: null,
  });
  useEffect(() => {
    if (!path) return;
    return onSnapshot(
      doc(firebase().db, path),
      (s) => setState({ data: s.exists() ? ({ ...(s.data() as T), id: s.id } as T) : null, loading: false, error: null }),
      (e) => setState({ data: null, loading: false, error: e.message }),
    );
  }, [path]);
  return state;
}

/** Lắng nghe realtime một query. `key` dùng để tạo lại listener khi query thay đổi. */
export function useQuery<T>(make: (() => Query<DocumentData>) | null, key: string): { data: T[]; loading: boolean; error: string | null } {
  const [state, setState] = useState<{ data: T[]; loading: boolean; error: string | null }>({ data: [], loading: true, error: null });
  useEffect(() => {
    if (!make) return;
    return onSnapshot(
      make(),
      (s) => setState({ data: s.docs.map((d) => ({ ...(d.data() as T), id: d.id })), loading: false, error: null }),
      (e) => setState({ data: [], loading: false, error: e.message }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

/** Team đang xem: team sales đã chọn (thiếu = Agency). */
export function useServiceTeam(): ServiceTeam {
  const { user } = useAuth();
  return user?.serviceTeam ?? "agency";
}

/** Team của khách đang mở: theo người phụ trách, để admin hoặc người hỗ trợ khác team vẫn thấy đúng bộ tiêu chí. */
export function useClientTeam(client: Client): ServiceTeam {
  const { user } = useAuth();
  const owner = useUsers().find((u) => u.uid === client.ownerId);
  return clientTeam(client, owner, user);
}

/** Catalog realtime. Gói, case, tiêu chí lấy theo `teamOverride`, thiếu thì theo team của người xem (Agency: catalog/packages, Team X: catalog/packagesX). */
export function useCatalog(teamOverride?: ServiceTeam) {
  const mine = useServiceTeam();
  const team = teamOverride ?? mine;
  const prices = useDoc<{ items: PriceItem[] }>("catalog/prices");
  const rules = useDoc<{ items: RuleRow[] }>("catalog/rules");
  const industries = useDoc<{ items: Industry[] }>("catalog/industries");
  const stats = useDoc<{ items: StatItem[] }>("catalog/stats");
  const packages = useDoc<{ items: StandardPackage[]; cases: CaseDef[]; criteria: Criterion[]; questions?: NeedQuestion[] }>(team === "x" ? "catalog/packagesX" : "catalog/packages");
  const visible = useMemo(() => visibleCatalog(packages.data?.criteria ?? [], packages.data?.cases ?? []), [packages.data]);
  const meta = useDoc<{ syncedAt: number; errors: string[] }>("catalog/meta");
  return {
    prices: prices.data?.items ?? [],
    rules: rules.data?.items ?? [],
    industries: industries.data?.items ?? [],
    stats: stats.data?.items ?? [],
    packages: packages.data?.items ?? [],
    ...visible,
    questions: packages.data?.questions ?? [],
    team,
    syncedAt: meta.data?.syncedAt ?? null,
    loading: prices.loading || industries.loading,
  };
}

export function useUsers() {
  const { user } = useAuth();
  // Tài khoản chờ duyệt / bị khoá không được đọc danh sách user (Security Rules) → không lắng nghe.
  const ok = !!user && user.active && isApproved(user);
  return useQuery<AppUser>(ok ? () => collection(firebase().db, "users") : null, ok ? `users:${user!.uid}` : "none").data;
}
