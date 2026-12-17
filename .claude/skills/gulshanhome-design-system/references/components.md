# Gulshan Home Component Catalogue

Build each component once in the shared UI package and reuse it across all surfaces. Every component lists its required variants and states. A component is not done until all states exist.

## Primitives

| Component | Variants | Required states / notes |
|---|---|---|
| `Button` | primary, secondary (outline), ghost, danger; sizes sm/md/lg | hover, focus-visible, active, disabled, loading (spinner replaces label, width fixed) |
| `IconButton` | ghost, filled | needs `aria-label`; 44px min target |
| `Input` / `Textarea` | default, with prefix (৳, +880), with suffix | label, hint, error, disabled, read-only |
| `PhoneInput` | BD only | fixed `+880` prefix, accepts `01XXXXXXXXX`, formats as `01XXX-XXXXXX` |
| `OtpInput` | 6 digits | auto-advance, paste support, `autocomplete="one-time-code"`, `inputmode="numeric"` |
| `Select` / `Combobox` | single, searchable | keyboard navigation, empty result |
| `Checkbox`, `Radio`, `Switch` | — | focus ring, disabled, label click target |
| `Badge` | neutral, success, warning, danger, offer | text + optional icon, never color only |
| `Chip` | filter, selectable | selected, removable |
| `Tooltip` | — | keyboard-triggerable, not for essential info |
| `Skeleton` | text, card, image | shimmer disabled under reduced motion |
| `Toast` | success, error, info | `aria-live`, auto-dismiss 4s, pausable on hover |
| `Modal` / `Sheet` | centered (desktop), bottom sheet (mobile) | focus trap, Esc, scroll lock |
| `Drawer` | left (filters/nav), right (cart) | same as modal |
| `Tabs`, `Accordion` | — | ARIA patterns from WAI-ARIA APG |
| `EmptyState` | — | illustration (optional), message, primary action |
| `ErrorState` | — | human message, retry action, support link |

## Commerce components (customer)

| Component | Notes |
|---|---|
| `ProductCard` | square image (1:1, `object-fit: cover`, cream bg), name (2 lines max), unit ("500 g", "1 L"), price, compare-at price struck through, discount badge, `AddToCartButton`. States: in stock, low stock ("Only 3 left"), out of stock (greyed, "Notify me"). |
| `AddToCartButton` | morphs into `QuantityStepper` after first add; optimistic; disables at max stock. |
| `QuantityStepper` | −/value/+, min 0 (removes at 0 with undo toast), max = stock or per-order limit. |
| `VariantSelector` | chip group for size/weight; shows price per variant; out-of-stock variants disabled with reason. |
| `PriceTag` | handles BDT formatting, discounts, per-unit price ("৳120/kg"). |
| `CategoryTile` | image + label, used in horizontal scroll on mobile. |
| `SearchBar` | debounced 250ms, recent searches, Bangla + English matching. |
| `CartDrawer` / `CartPage` | line items, substitution preference per item, delivery fee, small-order fee, total, sticky checkout CTA. |
| `DeliveryAreaPicker` | Gulshan 1 / Gulshan 2 / Banani, out-of-area message with waitlist. |
| `AddressForm` | area, road, house, flat/floor, landmark, delivery note, optional map pin. |
| `SlotPicker` | "ASAP (30–45 min)" + scheduled slots; disabled slots show reason. |
| `PaymentMethodPicker` | bKash, Nagad, card (via gateway), Cash on Delivery; logos at equal visual weight. |
| `OrderTracker` | vertical timeline with status icons, rider name/phone (masked), ETA. |
| `SubstitutionCard` | original vs suggested item, price diff, Accept / Reject / Call me. |

## Internal panel components (admin / ops / store / rider)

| Component | Notes |
|---|---|
| `DataTable` | sortable, filterable, paginated server-side, sticky header, row selection, bulk actions, density toggle, empty/loading/error. Converts to cards below `md`. |
| `StatCard` | label, value (tabular-nums), delta vs previous period, sparkline optional. |
| `StatusChip` | uses order status color map in tokens.md. |
| `Timeline` / `AuditTrail` | actor, action, timestamp (Asia/Dhaka), diff. |
| `KanbanBoard` (ops) | order columns by status, drag only where transition is allowed. |
| `PickList` (store) | checklist of items to pick, mark found / not found / substitute. |
| `RiderTaskCard` (rider) | address, map link, call button, COD amount, big "Picked up" / "Delivered" actions with confirm. |
| `ConfirmDialog` | required for destructive or irreversible actions; danger variant names the object. |

## Iconography and imagery
- One icon set only (Lucide or Phosphor, decide once). 20px default, 24px in nav, 1.5px stroke.
- Product photos on light neutral backgrounds, consistent crop, WebP/AVIF, responsive `srcset`.
- Hero imagery: real produce and Dhaka neighbourhood context; no generic stock "smiling person with laptop".
- Illustrations (empty states): simple line style in green-300/saffron-100, used rarely.
