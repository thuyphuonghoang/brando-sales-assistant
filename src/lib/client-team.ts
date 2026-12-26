import type { AppUser, Client, ServiceTeam } from "./types";

type HasTeam = Pick<AppUser, "serviceTeam"> | null | undefined;

/** Team dịch vụ của khách: theo người phụ trách; chưa rõ thì theo lần quét đã lưu, rồi mới tới người đang xem. */
export function clientTeam(client: Pick<Client, "scan">, owner: HasTeam, viewer?: HasTeam): ServiceTeam {
  return owner?.serviceTeam ?? client.scan?.team ?? viewer?.serviceTeam ?? "agency";
}
