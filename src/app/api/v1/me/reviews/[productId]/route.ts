import { requirePermission, requirePrincipal } from "@/server/auth/authorize";
import { getDb } from "@/server/db/client";
import { assertSameOrigin, handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { reviewInput } from "@/server/modules/reviews/reviews.schema";
import { deleteMyReview, myReview, saveReview } from "@/server/modules/reviews/reviews.service";

async function reviewer(req: Request) {
  const db = getDb();
  const principal = await requirePrincipal(db, req, "shop");
  requirePermission(principal, "review:write");
  return { db, principal };
}

/** GET: the customer's own review of a product (any status), or null. */
export const GET = handleWithParams<{ productId: string }>(async (req, _meta, params) => {
  const productId = parseParam(params.productId, idParam);
  const { db, principal } = await reviewer(req);
  return json({ review: await myReview(db, principal.userId, productId) });
});

/** PUT { rating, title?, body? }: write or rewrite the review. Needs a delivered order with the product. */
export const PUT = handleWithParams<{ productId: string }>(async (req, _meta, params) => {
  const productId = parseParam(params.productId, idParam);
  assertSameOrigin(req);
  const { db, principal } = await reviewer(req);
  const input = await parseJson(req, reviewInput);
  return json({ review: await saveReview(db, principal.userId, productId, input) });
});

/** DELETE: remove the own review. */
export const DELETE = handleWithParams<{ productId: string }>(async (req, _meta, params) => {
  const productId = parseParam(params.productId, idParam);
  assertSameOrigin(req);
  const { db, principal } = await reviewer(req);
  await deleteMyReview(db, principal.userId, productId);
  return json({ ok: true });
});
