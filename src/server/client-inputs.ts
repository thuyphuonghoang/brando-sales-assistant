import "server-only";
import { z } from "zod";

const link = z.string().trim().max(500).optional().or(z.literal(""));

/** Link các kênh của khách, dùng khi tạo hồ sơ và khi sửa link ở Bước 1. */
export const InputsSchema = z.object({
  website: link,
  mapsUrl: link,
  fanpage: link,
  taxCode: z.string().trim().max(20).optional().or(z.literal("")),
  tiktok: link,
  instagram: link,
  tripadvisor: link,
  booking: link,
  agoda: link,
});
