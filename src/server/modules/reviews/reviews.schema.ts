import { z } from "zod";

export const reviewInput = z.strictObject({
  rating: z.number().int().min(1).max(5),
  title: z.string().trim().max(80).nullish(),
  body: z.string().trim().max(2000).nullish(),
});
export type ReviewInput = z.infer<typeof reviewInput>;

export const moderateInput = z.strictObject({ status: z.enum(["published", "hidden"]) });

export const reviewListQuery = z.strictObject({
  status: z.enum(["pending", "published", "hidden"]).default("pending"),
});
