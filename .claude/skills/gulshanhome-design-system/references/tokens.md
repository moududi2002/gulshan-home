# Gulshan Home Design Tokens

All UI code must reference these tokens. If a token is missing, add it here first (with a reason), then use it.

## Color palette

### Brand green (primary)
| Token | Hex | Use |
|---|---|---|
| `--gh-green-50` | `#EEF5F0` | Selected row, subtle highlight |
| `--gh-green-100` | `#D6E8DC` | Tag backgrounds |
| `--gh-green-300` | `#8DBF9F` | Illustrations, progress track |
| `--gh-green-600` | `#2A7349` | Focus ring, links on cream |
| `--gh-green-700` | `#1F5D3A` | **Primary buttons, brand** |
| `--gh-green-800` | `#174A2E` | Primary hover/pressed |
| `--gh-green-900` | `#0F3320` | Footer, dark sections |

### Saffron (accent — max one accent element per viewport)
| Token | Hex | Use |
|---|---|---|
| `--gh-saffron-100` | `#FBEFD6` | Offer banner background |
| `--gh-saffron-500` | `#E2A33B` | Badge / offer fill (text on it must be `--gh-ink-900`) |
| `--gh-saffron-700` | `#9A6512` | Accent text on light backgrounds |

### Neutrals
| Token | Hex | Use |
|---|---|---|
| `--gh-cream-50` | `#FBF8F2` | Page canvas (customer) |
| `--gh-white` | `#FFFFFF` | Cards, surfaces |
| `--gh-stone-100` | `#F3EFE7` | Input background, skeleton base |
| `--gh-stone-200` | `#E7E2D8` | Borders, dividers |
| `--gh-stone-400` | `#B9B2A4` | Disabled icons |
| `--gh-ink-600` | `#5B6157` | Secondary text (≥ 4.5:1 on cream) |
| `--gh-ink-900` | `#1C1F1A` | Primary text |

Internal panels (admin/ops/store) use `--gh-white` canvas with `--gh-stone-100` sidebars instead of cream.

### Semantic
| Token | Hex | Use |
|---|---|---|
| `--gh-success-600` | `#2E7D4F` | Delivered, paid |
| `--gh-warning-600` | `#8F5600` | Delayed, substitution pending |
| `--gh-danger-600` | `#B3261E` | Errors, cancelled, out of stock |
| `--gh-info-600` | `#1E5A8A` | Informational |
Each semantic color has a `-50` background tint (`#EAF5EE`, `#FFF4E0`, `#FCEBEA`, `#E8F1F8`).

### Order status color map
| Status | Token | Icon |
|---|---|---|
| pending_payment | warning | clock |
| confirmed | info | check-circle |
| sourcing / packing | info | basket |
| out_for_delivery | green-700 | bike |
| delivered | success | home-check |
| cancelled / failed | danger | x-circle |

## Typography

```css
--gh-font-display: "Fraunces", Georgia, serif;          /* h1/h2 on customer site only */
--gh-font-sans: "Inter", system-ui, sans-serif;          /* everything else */
--gh-font-bangla: "Hind Siliguri", "Noto Sans Bengali", sans-serif;
```

| Token | Size / line-height | Weight | Use |
|---|---|---|---|
| `display` | 40/48 (mobile 32/40) | 600 Fraunces | Hero headline |
| `h1` | 32/40 (mobile 26/34) | 600 | Page title |
| `h2` | 24/32 | 600 | Section title |
| `h3` | 18/26 | 600 | Card title |
| `body` | 16/24 | 400 | Default text |
| `body-sm` | 14/20 | 400 | Secondary text, tables |
| `caption` | 12/16 | 500 | Labels, meta (never for essential info) |
| `price` | 18/24 | 600 tabular-nums | Product price |

Bangla text: line-height ×1.15 of the English value, never below 1.6.

## Spacing
`--gh-space-1: 4px` · `2: 8px` · `3: 12px` · `4: 16px` · `6: 24px` · `8: 32px` · `12: 48px` · `16: 64px` · `24: 96px`

## Radius
`--gh-radius-sm: 6px` · `md: 10px` · `lg: 16px` · `xl: 24px` · `full: 9999px`

## Shadows
```css
--gh-shadow-card: 0 1px 2px rgba(28,31,26,.04), 0 2px 8px rgba(28,31,26,.06);
--gh-shadow-overlay: 0 8px 32px rgba(28,31,26,.16);
```

## Motion
```css
--gh-duration-micro: 120ms;
--gh-duration-standard: 200ms;
--gh-duration-large: 320ms;
--gh-ease-enter: cubic-bezier(0.2, 0.8, 0.2, 1);
--gh-ease-exit: cubic-bezier(0.4, 0, 1, 1);
```

## Z-index
`base 0` · `sticky 10` · `dropdown 20` · `drawer 30` · `modal 40` · `toast 50`

## Tailwind mapping (if Tailwind is used)

Extend `theme` with the tokens above, referencing the CSS variables (e.g. `colors.brand.DEFAULT = 'var(--gh-green-700)'`). Disallow arbitrary values in review (`bg-[#...]`, `p-[13px]`).
