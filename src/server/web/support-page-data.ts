import { desc, eq } from "drizzle-orm";
import type { Database } from "../db/client";
import { orders } from "../db/schema";
import { TICKET_CATEGORIES } from "../modules/support/support.schema";
import { formatDay } from "@/lib/dhaka-time";
import { formatPaisa } from "@/lib/money";

/** Options for the contact form: categories and the customer's 20 latest orders. */
export async function supportFormOptions(db: Database, userId: string) {
  const rows = await db
    .select({
      id: orders.id,
      orderNo: orders.orderNo,
      createdAt: orders.createdAt,
      total: orders.grandTotalPaisa,
    })
    .from(orders)
    .where(eq(orders.userId, userId))
    .orderBy(desc(orders.createdAt))
    .limit(20);
  return {
    categories: Object.entries(TICKET_CATEGORIES).map(([value, label]) => ({ value, label })),
    orders: rows.map((o) => ({
      id: o.id,
      label: `${o.orderNo} · ${formatDay(o.createdAt)} · ${formatPaisa(o.total)}`,
    })),
  };
}
