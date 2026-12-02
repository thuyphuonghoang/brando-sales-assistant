import { redirect } from "next/navigation";
import { getSessionUser } from "@/server/auth";
import { AppShell } from "@/components/app-shell";
import { isApproved } from "@/lib/types";

// Mọi trang nội bộ yêu cầu session cookie hợp lệ (email đã xác minh + user active).
// Tài khoản chưa được admin duyệt chỉ thấy màn hình "Chờ duyệt" (AppShell), không render trang con.
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  return <AppShell>{isApproved(user) ? children : null}</AppShell>;
}
