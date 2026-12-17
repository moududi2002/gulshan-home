import { getDb } from "@/server/db/client";
import { handle, json } from "@/server/http/handler";
import { getCategoryTree } from "@/server/modules/catalog/catalog.query";

/** GET: the active category tree (public). */
export const GET = handle(async () => json({ categories: await getCategoryTree(getDb()) }));
