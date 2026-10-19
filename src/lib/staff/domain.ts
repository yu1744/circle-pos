import { z } from "zod";
export const staffInputSchema = z.object({
  name: z.string().trim().min(1).max(40),
  active: z.boolean(),
  sortOrder: z.number().int().min(0).max(100_000),
}).strict();
