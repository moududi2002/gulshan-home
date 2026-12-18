import { requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { handle, json, parseQuery } from "@/server/http/handler";
import { reviewListQuery } from "@/server/modules/reviews/reviews.schema";
import { listReviewsForModeration } from "@/server/modules/reviews/reviews.service";

/** GET ?status=pending|published|hidden: reviews to moderate (oldest pending first). */
export const GET = handle(async (req) => {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "admin");
  const { status } = parseQuery(req, reviewListQuery);
  return json(await listReviewsForModeration(db, principal, status));
});
