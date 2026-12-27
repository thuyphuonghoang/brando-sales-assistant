import type { AppUser, Client, ServiceTeam } from "./types";

type HasTeam = Pick<AppUser, "serviceTeam"> | null | undefined;

/** Team dịch vụ của khách: team admin chọn khi tạo hồ sơ, không có thì theo người phụ trách; chưa rõ thì theo lần quét đã lưu, rồi mới tới người đang xem. */
export function clientTeam(client: Pick<Client, "scan" | "serviceTeam">, owner: HasTeam, viewer?: HasTeam): ServiceTeam {
  return client.serviceTeam ?? owner?.serviceTeam ?? client.scan?.team ?? viewer?.serviceTeam ?? "agency";
}
