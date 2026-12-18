import { handleWithParams, json, parseJson, parseParam } from "@/server/http/handler";
import { adminWriteActor } from "@/server/modules/catalog/admin-route";
import { idParam } from "@/server/modules/catalog/catalog.schema";
import { moderateInput } from "@/server/modules/reviews/reviews.schema";
import { moderateReview } from "@/server/modules/reviews/reviews.service";

/** PATCH { status: published | hidden }: show or hide a review. Audited. */
export const PATCH = handleWithParams<{ id: string }>(async (req, meta, params) => {
  const id = parseParam(params.id, idParam);
  const { db, actor } = await adminWriteActor(req, meta);
  const { status } = await parseJson(req, moderateInput);
  return json({ review: await moderateReview(db, actor, id, status) });
});
