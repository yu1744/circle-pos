import { z } from "zod";

export const CUSTOMER_SOURCES = { kiosk: "セルフ注文", monitor: "呼出表示", customerDisplay: "お客様表示" } as const;
export type CustomerSource = keyof typeof CUSTOMER_SOURCES;
export const customerAlertSchema = z.object({
  action: z.literal("report"), source: z.enum(["kiosk", "monitor", "customerDisplay"]),
  terminalId: z.uuid(), eventId: z.uuid(), message: z.string().trim().min(1).max(500),
  callNumber: z.string().regex(/^A-\d{2,8}$/).optional(),
}).strict();
export type CustomerAlert = { id: string; eventId: string; source: CustomerSource; message: string; callNumber?: string; updatedAt: number };
