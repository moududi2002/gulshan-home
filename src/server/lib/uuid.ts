import { randomBytes } from "node:crypto";

/**
 * UUID version 7 (RFC 9562): 48-bit Unix-ms timestamp + random bits.
 * Time-ordered, so B-tree indexes on primary keys stay compact.
 * PostgreSQL 16 has no built-in uuidv7(), so ids are generated in the app.
 */
export function uuidv7(now: number = Date.now()): string {
  const bytes = randomBytes(16);
  let ts = Math.floor(now);
  for (let i = 5; i >= 0; i--) {
    bytes[i] = ts % 256;
    ts = Math.floor(ts / 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x70; // version 7
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // RFC 4122 variant
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
