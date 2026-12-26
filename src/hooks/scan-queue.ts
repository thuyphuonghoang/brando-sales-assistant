"use client";
import { collection, limit, orderBy, query, where } from "firebase/firestore";
import { firebase } from "@/lib/firebase/client";
import { OPEN_STATUSES, queueOrder } from "@/lib/scan-queue";
import { isApproved, type ScanConfig, type ScanRequest } from "@/lib/types";
import { useAuth } from "@/components/auth-provider";
import { useDoc, useQuery } from "./firestore";

function useOk() {
  const { user } = useAuth();
  return !!user && user.active && isApproved(user);
}

/** Các yêu cầu còn trong Hàng chờ (chờ hoặc đang quét), xếp theo thứ tự chạy. */
export function useOpenQueue(): { data: ScanRequest[]; loading: boolean } {
  const ok = useOk();
  const q = useQuery<ScanRequest>(
    ok ? () => query(collection(firebase().db, "scanQueue"), where("status", "in", OPEN_STATUSES)) : null,
    ok ? "scanQueue:open" : "none",
  );
  return { data: queueOrder(q.data), loading: q.loading };
}

/** 30 yêu cầu gần nhất, kể cả đã xong (cho trang Hàng chờ). */
export function useRecentQueue(): ScanRequest[] {
  const ok = useOk();
  return useQuery<ScanRequest>(
    ok ? () => query(collection(firebase().db, "scanQueue"), orderBy("createdAt", "desc"), limit(30)) : null,
    ok ? "scanQueue:recent" : "none",
  ).data;
}

/** Yêu cầu quét gần đây của mọi khách, cho trang Luồng dữ liệu của admin. */
export function useFlowQueue(): { data: ScanRequest[]; loading: boolean; error: string | null } {
  const { user } = useAuth();
  const ok = useOk() && user?.role === "admin";
  return useQuery<ScanRequest>(
    ok ? () => query(collection(firebase().db, "scanQueue"), orderBy("createdAt", "desc"), limit(500)) : null,
    ok ? "scanQueue:flow" : "none",
  );
}

/** Mọi yêu cầu của một khách, mới nhất trước. */
export function useClientQueue(clientId: string): ScanRequest[] {
  const ok = useOk();
  const q = useQuery<ScanRequest>(
    ok ? () => query(collection(firebase().db, "scanQueue"), where("clientId", "==", clientId)) : null,
    ok ? `scanQueue:client:${clientId}` : "none",
  );
  return [...q.data].sort((a, b) => b.createdAt - a.createdAt);
}

/** Công tắc của Hàng chờ quét (config/scan). */
export function useScanConfig(): ScanConfig {
  const ok = useOk();
  const d = useDoc<ScanConfig>(ok ? "config/scan" : null).data;
  return { ...d, pausedPlatforms: d?.pausedPlatforms ?? [] };
}
