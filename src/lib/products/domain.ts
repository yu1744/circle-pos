import { z } from "zod";

export const productSchema = z.object({
  name: z.string().trim().min(1).max(100),
  price: z.number().int().min(1).max(100_000),
  category: z.string().trim().max(50),
  imageUrl: z.union([z.literal(""), z.url().max(2048).refine(value => new URL(value).protocol === "https:")]),
  sortOrder: z.number().int().min(0).max(100_000),
  isAvailable: z.boolean(),
  isHidden: z.boolean(),
  revision: z.number().int().min(0),
}).strict();
