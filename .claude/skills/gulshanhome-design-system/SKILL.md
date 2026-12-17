---
name: gulshanhome-design-system
description: Gulshan Home brand, design tokens, typography, spacing, components, motion, responsive and accessibility rules. Use whenever building or restyling any UI in Gulshan Home (customer site, admin, operations, store portal, rider app), creating components, choosing colors or fonts, or reviewing a screen for visual quality.
---

# Gulshan Home Design System

Gulshan Home is a premium hyperlocal grocery and essentials delivery service for Gulshan 1, Gulshan 2 and Banani, Dhaka. The UI must feel **calm, fresh, trustworthy and local** — like a well-run neighbourhood store, not a generic template or a discount marketplace.

This skill is the single source of truth for every visual decision. Do not invent new colors, font sizes, radii or shadows: use the tokens in [references/tokens.md](references/tokens.md).

## When to use

- Creating or editing any page, layout or component, in any of the five surfaces.
- Picking colors, fonts, spacing, icons, imagery or animation.
- Reviewing a screen before it is marked done (run the checklists below).

## Brand principles

1. **Fresh and natural** — warm off-white canvas, deep leaf green as the brand color, produce photography as the hero. No neon, no purple gradients.
2. **Quiet confidence** — generous whitespace, few colors per screen, one primary action per view.
3. **Local and bilingual** — English and Bangla (বাংলা) must both look native. Prices in BDT as `৳1,250`. Area names (Gulshan 1, Gulshan 2, Banani) appear in copy where they help trust.
4. **Speed you can feel** — instant feedback, skeletons instead of spinners, optimistic cart updates.
5. **Operational clarity** — admin/ops/store/rider panels favour density and legibility over decoration; same tokens, tighter spacing scale.

## Workflow for any UI task

1. Identify the surface: `customer`, `admin`, `ops`, `store`, `rider`. Customer = airy, emotional. Internal panels = dense, data-first. Rider = mobile-only, large touch targets, works one-handed in sunlight.
2. Reuse an existing component before creating one. Check [references/components.md](references/components.md) for the catalogue and its required states.
3. Build mobile-first (360px), then scale up through the breakpoints.
4. Use only tokens (CSS variables / Tailwind theme keys). No raw hex values or arbitrary pixel values in components.
5. Add every state: default, hover, focus-visible, active, disabled, loading, empty, error.
6. Apply motion rules (below) and respect `prefers-reduced-motion`.
7. Run the **Accessibility checklist** and the **Anti-generic checklist** ([references/anti-generic-checklist.md](references/anti-generic-checklist.md)) before saying the work is done.

## Core tokens (summary)

Full values and Tailwind/CSS mapping are in [references/tokens.md](references/tokens.md).

| Role | Token | Value |
|---|---|---|
| Brand primary | `--gh-green-700` | `#1F5D3A` (leaf green) |
| Primary hover | `--gh-green-800` | `#174A2E` |
| Accent (sparingly) | `--gh-saffron-500` | `#E2A33B` (offers, badges) |
| Canvas | `--gh-cream-50` | `#FBF8F2` |
| Surface | `--gh-white` | `#FFFFFF` |
| Ink (text) | `--gh-ink-900` | `#1C1F1A` |
| Muted text | `--gh-ink-600` | `#5B6157` |
| Border | `--gh-stone-200` | `#E7E2D8` |
| Success / Warning / Danger / Info | semantic tokens | see tokens.md |

**Typography:** Display/headings `Fraunces` (serif, used sparingly for warmth); UI/body `Inter`; Bangla `Hind Siliguri` (fallback `Noto Sans Bengali`). Numerals and prices use `font-variant-numeric: tabular-nums`.

**Spacing:** 4px base scale — 4, 8, 12, 16, 24, 32, 48, 64, 96. Customer pages use 16–24px gutters on mobile, 32px+ on desktop. Internal panels use 8–16.

**Radius:** `sm 6px` inputs/chips, `md 10px` buttons, `lg 16px` cards, `xl 24px` sheets and modals, `full` avatars/pills. Never mix more than two radii in one component.

**Elevation:** Prefer borders over shadows. Max two shadow levels: `shadow-card` and `shadow-overlay`.

## Layout and responsive standards

| Breakpoint | Width | Notes |
|---|---|---|
| `xs` | 360 | Base design target. Bottom nav, sticky cart bar. |
| `sm` | 640 | 2-column product grid. |
| `md` | 768 | Tablet; side filters become a drawer. |
| `lg` | 1024 | Desktop header with search; 4-column grid. |
| `xl` | 1280 | Max content width `1200px`, centred. |
| `2xl` | 1536 | Keep max width; do not stretch grids. |

Rules:
- Product grid: 2 cols (xs–sm), 3 (md), 4 (lg), 5 (xl+, only on category pages).
- Touch targets ≥ 44×44px; rider app ≥ 56px.
- No horizontal scroll at any width except intentional carousels (with scroll-snap and visible affordance).
- Sticky elements: header (customer), cart summary bar (mobile), action bar (rider). Never more than two sticky layers at once.
- Admin tables become stacked cards below `md`.

## Motion and interaction

- Durations: `120ms` micro (hover, press), `200ms` standard (dropdowns, toasts), `320ms` large (sheets, page sections). Never above 400ms.
- Easing: `cubic-bezier(0.2, 0.8, 0.2, 1)` for enter, `cubic-bezier(0.4, 0, 1, 1)` for exit.
- Animate only `transform` and `opacity`.
- Signature moments (use these, not random effects): add-to-cart button morphs into a quantity stepper; cart badge does a single 1.0→1.15→1.0 pulse; order tracking progress line fills smoothly.
- No parallax, no auto-playing carousels faster than 6s, no bounce easing, no confetti except first-order success.
- Wrap all non-essential motion in `@media (prefers-reduced-motion: no-preference)`.

## Accessibility requirements (WCAG 2.2 AA)

- [ ] Text contrast ≥ 4.5:1 (≥ 3:1 for ≥ 24px or 18.66px bold). UI component boundaries ≥ 3:1.
- [ ] Every interactive element is reachable and operable by keyboard; visible `:focus-visible` ring (`2px` `--gh-green-600` with `2px` offset).
- [ ] Semantic HTML first (`button`, `a`, `nav`, `main`, `form`, `label`). ARIA only when no native element fits.
- [ ] All images have meaningful `alt` (product name + variant) or `alt=""` if decorative.
- [ ] Form fields have visible labels, error text linked with `aria-describedby`, and errors announced (`aria-live="polite"`).
- [ ] Status never conveyed by color alone (order status chips have text + icon).
- [ ] `lang="en"` on the document and `lang="bn"` on Bangla segments.
- [ ] Modals trap focus, close on `Esc`, and return focus to the trigger.
- [ ] Pages usable at 200% zoom and 320px width.

## Content and copy

- Sentence case for buttons and headings: "Add to cart", not "ADD TO CART".
- Prices: `৳` before number, thousands separator, no decimals unless non-zero (`৳85`, `৳1,250`, `৳12.50`).
- Delivery promises must be specific and true: "Delivery in 30–45 min to Gulshan 2", never "Lightning fast!!!".
- Empty states always offer a next action.
- Never use lorem ipsum or fake brand names in finished UI; use realistic Dhaka grocery products.

## Definition of done (UI)

- [ ] Only tokens used; no raw hex, no arbitrary spacing.
- [ ] All states implemented (default/hover/focus/active/disabled/loading/empty/error).
- [ ] Verified at 360, 768, 1024, 1440 widths.
- [ ] Accessibility checklist passed.
- [ ] Anti-generic checklist passed.
- [ ] Bangla text renders correctly (no broken conjuncts, adequate line-height ≥ 1.6).

For testing these rules, hand off to the `gulshanhome-quality-check` skill.
