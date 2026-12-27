"use client";
import Link from "next/link";
import type { Client } from "@/lib/types";
import { IndustrySelect } from "@/components/client/industry-select";
import { ActivityLog, MembersPanel } from "@/components/collab-widgets";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";

/** Thông tin ít dùng của hồ sơ, mở khi cần để màn hình 5 bước chỉ còn việc tư vấn. */
export function ClientInfo({ client }: { client: Client }) {
  return (
    <Dialog>
      <DialogTrigger render={<Button size="sm" variant="ghost" data-testid="client-info" />}>Thông tin hồ sơ</DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Thông tin hồ sơ</DialogTitle>
        </DialogHeader>
        <section className="space-y-2">
          <h3 className="font-semibold">Ngành</h3>
          <IndustrySelect client={client} />
        </section>
        <section className="space-y-2">
          <h3 className="font-semibold">Thành viên</h3>
          <MembersPanel client={client} />
        </section>
        <section className="space-y-2">
          <h3 className="font-semibold">Hoạt động</h3>
          <div className="max-h-52 overflow-y-auto">
            <ActivityLog clientId={client.id} />
          </div>
        </section>
        <Link href={`/clients/${client.id}/details`} className="text-muted-foreground underline underline-offset-2 hover:text-primary">
          Xem dữ liệu nhập ở bản cũ
        </Link>
      </DialogContent>
    </Dialog>
  );
}
