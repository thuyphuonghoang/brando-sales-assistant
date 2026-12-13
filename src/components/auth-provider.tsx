"use client";
import { createContext, useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithCredential,
  signInWithPopup,
  signOut as fbSignOut,
  type User,
} from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";
import { firebase, usingEmulators } from "@/lib/firebase/client";
import type { AppUser } from "@/lib/types";

interface AuthState {
  fbUser: User | null;
  user: AppUser | null;
  loading: boolean;
  signInWithGoogle: () => Promise<void>;
  /** Chỉ dùng với emulator: đăng nhập bằng email giả lập. */
  signInEmulator: (email: string, name: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export class LoginError extends Error {}

async function createSession(u: User) {
  // Mọi email đã xác minh đều được tạo session; tài khoản mới phải chờ admin duyệt.
  if (!u.email || !u.emailVerified) {
    await fbSignOut(firebase().auth);
    throw new LoginError("Email chưa được xác minh, vui lòng dùng tài khoản Google khác");
  }
  // Token vừa có từ cửa sổ đăng nhập Google còn mới: không ép làm mới (bớt một lượt gọi mạng).
  const idToken = await u.getIdToken();
  const res = await fetch("/api/auth/session", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  if (!res.ok) {
    await fbSignOut(firebase().auth);
    const data = await res.json().catch(() => ({}));
    throw new LoginError(data.error || "Đăng nhập thất bại");
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [fbUser, setFbUser] = useState<User | null>(null);
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const router = useRouter();

  useEffect(() => {
    const { auth } = firebase();
    return onAuthStateChanged(auth, (u) => {
      setFbUser(u);
      if (!u) {
        setUser(null);
        setLoading(false);
      }
    });
  }, []);

  useEffect(() => {
    if (!fbUser) return;
    const { db } = firebase();
    return onSnapshot(
      doc(db, "users", fbUser.uid),
      (s) => {
        setUser(s.exists() ? (s.data() as AppUser) : null);
        setLoading(false);
      },
      () => {
        setUser(null);
        setLoading(false);
      },
    );
  }, [fbUser]);

  const value: AuthState = {
    fbUser,
    user,
    loading,
    async signInWithGoogle() {
      const provider = new GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      const cred = await signInWithPopup(firebase().auth, provider);
      await createSession(cred.user);
    },
    async signInEmulator(email, name) {
      if (!usingEmulators) throw new Error("Chỉ dùng được với emulator");
      const fake = JSON.stringify({ sub: email, email, email_verified: true, name });
      const cred = await signInWithCredential(firebase().auth, GoogleAuthProvider.credential(fake));
      await createSession(cred.user);
    },
    async signOut() {
      await fetch("/api/auth/session", { method: "DELETE" });
      await fbSignOut(firebase().auth);
      router.replace("/login");
      router.refresh();
    },
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth phải nằm trong AuthProvider");
  return v;
}
