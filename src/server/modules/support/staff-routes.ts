import { requirePrincipal } from "../../auth/authorize";
import { getDb } from "../../db/client";
import { handle, handleWithParams, json, parseJson, parseParam, parseQuery } from "../../http/handler";
import { idParam } from "../catalog/catalog.schema";
import { staffWrite } from "../sourcing/staff-route";
import { staffReplyInput, ticketListQuery, updateTicketInput } from "./support.schema";
import { getTicket, listTickets, staffReply, updateTicket } from "./support.service";

/**
 * The staff ticket API, mounted for the support desk (/api/v1/support/...) and for operations
 * managers (/api/v1/ops/support/...). Both need the support:manage permission.
 */
type DeskSurface = "support" | "ops";

export const ticketListRoute = (surface: DeskSurface) =>
  handle(async (req) => {
    const db = getDb();
    const principal = await requirePrincipal(db, req, surface);
    return json(await listTickets(db, principal, parseQuery(req, ticketListQuery)));
  });

export const ticketRoutes = (surface: DeskSurface) => ({
  GET: handleWithParams<{ id: string }>(async (req, _meta, params) => {
    const id = parseParam(params.id, idParam);
    const db = getDb();
    const principal = await requirePrincipal(db, req, surface);
    return json(await getTicket(db, principal, id));
  }),
  PATCH: handleWithParams<{ id: string }>(async (req, meta, params) => {
    const id = parseParam(params.id, idParam);
    const { db, actor } = await staffWrite(req, meta, surface);
    return json({ ticket: await updateTicket(db, actor, id, await parseJson(req, updateTicketInput)) });
  }),
});

export const ticketMessageRoute = (surface: DeskSurface) =>
  handleWithParams<{ id: string }>(async (req, meta, params) => {
    const id = parseParam(params.id, idParam);
    const { db, actor } = await staffWrite(req, meta, surface);
    const result = await staffReply(db, actor, id, await parseJson(req, staffReplyInput));
    return json(result, { status: 201 });
  });
