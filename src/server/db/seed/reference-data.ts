/**
 * Reference data every environment needs. No demo products, stores or customers here:
 * those come from the admin panel (or a separate dev-only seed later).
 */

export const ROLE_SEED = [
  { key: "customer", name: "Customer", rank: 0, isStaff: false, description: "Shops and manages own orders" },
  {
    key: "rider",
    name: "Rider",
    rank: 10,
    isStaff: true,
    description: "Delivers assigned orders, collects COD",
  },
  {
    key: "store_staff",
    name: "Store staff",
    rank: 10,
    isStaff: true,
    description: "Picks and packs orders for their store",
  },
  {
    key: "store_owner",
    name: "Store owner",
    rank: 20,
    isStaff: true,
    description: "Store staff plus stock, staff and hours of their store",
  },
  {
    key: "support",
    name: "Customer support",
    rank: 30,
    isStaff: true,
    description: "Tickets, order lookup, small refunds",
  },
  {
    key: "ops_agent",
    name: "Operations agent",
    rank: 40,
    isStaff: true,
    description: "Runs live orders in assigned zones",
  },
  {
    key: "ops_manager",
    name: "Operations manager",
    rank: 50,
    isStaff: true,
    description: "Ops agent plus overrides, refunds, COD reconciliation, zones and slots",
  },
  {
    key: "admin",
    name: "Administrator",
    rank: 80,
    isStaff: true,
    description: "Catalog, pricing, promotions, stores, staff, reports",
  },
  {
    key: "super_admin",
    name: "Super administrator",
    rank: 100,
    isStaff: true,
    description: "Full control incl. roles, settings and audit log",
  },
] as const;

/** Launch zones. Fees stay 0 until the owner sets the real amounts in the admin panel. */
export const ZONE_SEED = [
  { code: "GULSHAN_1", nameEn: "Gulshan 1", nameBn: "গুলশান ১", sortOrder: 1 },
  { code: "GULSHAN_2", nameEn: "Gulshan 2", nameBn: "গুলশান ২", sortOrder: 2 },
  { code: "BANANI", nameEn: "Banani", nameBn: "বনানী", sortOrder: 3 },
] as const;

export const CATEGORY_SEED = [
  { slug: "fruits-vegetables", nameEn: "Fruits & Vegetables", nameBn: "ফল ও সবজি" },
  { slug: "meat-fish", nameEn: "Meat & Fish", nameBn: "মাছ ও মাংস" },
  { slug: "dairy-eggs", nameEn: "Dairy & Eggs", nameBn: "দুধ ও ডিম" },
  { slug: "bakery", nameEn: "Bakery", nameBn: "বেকারি" },
  { slug: "snacks-beverages", nameEn: "Snacks & Beverages", nameBn: "স্ন্যাকস ও পানীয়" },
  { slug: "rice-lentils-essentials", nameEn: "Rice, Lentils & Essentials", nameBn: "চাল, ডাল ও নিত্যপণ্য" },
  { slug: "household-cleaning", nameEn: "Household Cleaning", nameBn: "ঘর পরিষ্কার" },
  { slug: "personal-care", nameEn: "Personal Care", nameBn: "ব্যক্তিগত যত্ন" },
  { slug: "baby-care", nameEn: "Baby Care", nameBn: "শিশুর যত্ন" },
  { slug: "kitchen-essentials", nameEn: "Kitchen Essentials", nameBn: "রান্নাঘর" },
  { slug: "pet-supplies", nameEn: "Pet Supplies", nameBn: "পোষা প্রাণীর পণ্য" },
  { slug: "other-daily-needs", nameEn: "Other Daily Needs", nameBn: "অন্যান্য দৈনন্দিন পণ্য" },
] as const;

/** Business settings decided in the PRD (all editable later from the admin panel). */
export const SETTING_SEED: { key: string; value: unknown; description: string }[] = [
  {
    key: "operating_hours",
    value: { timezone: "Asia/Dhaka", open: "08:00", close: "22:00" },
    description: "Daily ordering and delivery hours (PRD Q1)",
  },
  {
    key: "delivery_modes",
    value: { scheduledSlotMinutes: 60, slotCutoffMinutes: 45, asapEnabled: true, asapTargetMinutes: 45 },
    description: "Scheduled 1-hour slots plus ASAP when riders are free (PRD Q2)",
  },
  {
    key: "substitution",
    value: { approvalTimeoutMinutes: 10, bestMatchMaxPriceIncreasePct: 10, weightTolerancePct: 10 },
    description: "Customer approval window and best-match limits (PRD Q13)",
  },
  {
    key: "sla_timers",
    value: {
      storeAcceptMinutes: 5,
      pickingMinutes: 20,
      riderPickupMinutes: 10,
      onlinePaymentPendingMinutes: 30,
    },
    description: "Escalation timers for ops alerts",
  },
  {
    key: "sourcing",
    value: { maxStoresPerOrder: 3 },
    description: "One order may be sourced from at most this many stores in the same zone (PRD Q7)",
  },
  {
    key: "payments",
    value: { enabledMethods: ["cod", "bkash"], codRoundToTaka: true },
    description:
      "Payment methods live at launch; Nagad and SSLCommerz added when merchant accounts exist (PRD Q10)",
  },
  {
    key: "refunds",
    value: { approvalRequiredAbovePaisa: null },
    description:
      "Refunds above this amount need ops_manager approval (PRD Q12). Amount to be set by the owner.",
  },
];
