import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  pgTable,
  primaryKey,
  smallint,
  text,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { createdAt, id, inet, timestamps, tz } from "./_shared";
import { otpPurpose, permissionScope, sessionSurface, userStatus } from "./enums";

/** Customers and staff share one table. Phone (E.164, +8801XXXXXXXXX) is the login identity. */
export const users = pgTable(
  "users",
  {
    id: id(),
    phone: text("phone").notNull(),
    name: text("name"),
    email: text("email"),
    status: userStatus("status").notNull().default("active"),
    phoneVerifiedAt: tz("phone_verified_at"),
    /** TOTP secret for staff 2FA, encrypted by the app with a key from the environment. Never plain. */
    totpSecretEnc: text("totp_secret_enc"),
    totpEnabledAt: tz("totp_enabled_at"),
    /** Last accepted TOTP time step: a code can never be used twice (replay protection). */
    totpLastStep: bigint("totp_last_step", { mode: "number" }),
    lastLoginAt: tz("last_login_at"),
    deletedAt: tz("deleted_at"),
    ...timestamps(),
  },
  (t) => [
    uniqueIndex("users_phone_uq").on(t.phone),
    uniqueIndex("users_email_lower_uq")
      .on(sql`lower(${t.email})`)
      .where(sql`${t.email} is not null`),
    check("users_phone_e164_bd", sql`${t.phone} ~ '^\\+8801[3-9][0-9]{8}$'`),
  ],
);

/** Roles: customer, rider, store_staff, store_owner, support, ops_agent, ops_manager, admin, super_admin. */
export const roles = pgTable(
  "roles",
  {
    id: id(),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    /** Higher rank = more privilege. Nobody may grant a role ranked above their own. */
    rank: smallint("rank").notNull(),
    isStaff: boolean("is_staff").notNull().default(true),
    ...timestamps(),
  },
  (t) => [uniqueIndex("roles_key_uq").on(t.key)],
);

/** Permission strings such as `order:read`, `refund:create`. Code checks permissions, never role names. */
export const permissions = pgTable(
  "permissions",
  {
    id: id(),
    key: text("key").notNull(),
    description: text("description"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("permissions_key_uq").on(t.key)],
);

/** Role → permission with a scope: all, own, store, assigned or zone. */
export const rolePermissions = pgTable(
  "role_permissions",
  {
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    permissionId: uuid("permission_id")
      .notNull()
      .references(() => permissions.id, { onDelete: "cascade" }),
    scope: permissionScope("scope").notNull().default("all"),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.roleId, t.permissionId] })],
);

export const userRoles = pgTable(
  "user_roles",
  {
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    roleId: uuid("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "restrict" }),
    grantedBy: uuid("granted_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.roleId] }), index("user_roles_role_idx").on(t.roleId)],
);

export const customerProfiles = pgTable("customer_profiles", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  preferredLanguage: text("preferred_language").notNull().default("en"),
  marketingOptIn: boolean("marketing_opt_in").notNull().default(false),
  /** Set by ops when a customer repeatedly refuses COD deliveries. */
  codBlocked: boolean("cod_blocked").notNull().default(false),
  firstOrderAt: tz("first_order_at"),
  ...timestamps(),
});

/**
 * Server-side sessions. Only the SHA-256 hash of the opaque cookie value is stored,
 * so a database leak does not leak usable sessions.
 */
export const sessions = pgTable(
  "sessions",
  {
    id: id(),
    tokenHash: text("token_hash").notNull(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    surface: sessionSurface("surface").notNull(),
    mfaVerifiedAt: tz("mfa_verified_at"),
    ip: inet("ip"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
    lastSeenAt: tz("last_seen_at").notNull().defaultNow(),
    idleExpiresAt: tz("idle_expires_at").notNull(),
    absoluteExpiresAt: tz("absolute_expires_at").notNull(),
    revokedAt: tz("revoked_at"),
  },
  (t) => [
    uniqueIndex("sessions_token_hash_uq").on(t.tokenHash),
    index("sessions_user_active_idx")
      .on(t.userId)
      .where(sql`${t.revokedAt} is null`),
  ],
);

/** OTP challenges: code stored as an HMAC, 5-minute expiry, attempt counter, single use. */
export const otpChallenges = pgTable(
  "otp_challenges",
  {
    id: id(),
    phone: text("phone").notNull(),
    purpose: otpPurpose("purpose").notNull(),
    codeHash: text("code_hash").notNull(),
    attempts: integer("attempts").notNull().default(0),
    maxAttempts: integer("max_attempts").notNull().default(5),
    expiresAt: tz("expires_at").notNull(),
    consumedAt: tz("consumed_at"),
    invalidatedAt: tz("invalidated_at"),
    ip: inet("ip"),
    userAgent: text("user_agent"),
    createdAt: createdAt(),
  },
  (t) => [
    index("otp_challenges_phone_created_idx").on(t.phone, t.createdAt.desc()),
    check("otp_attempts_nonneg", sql`${t.attempts} >= 0`),
  ],
);
