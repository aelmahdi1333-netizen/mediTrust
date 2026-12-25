# mediTrust Design System — «خيط السجل» (Khait Al-Sejel)

## 1. Brand Concept & Signature Motif
**«خيط السجل» (The Record Thread)** is mediTrust's Arabic-first, institutional medical-record identity.
A patient's health history is not a pile of loose papers — it is one continuous, verified clinical thread connecting prescriptions, lab trends, emergency summary, clinic QR, and appointments across family members and care providers.

- **Brand Mark:** Deep Navy (`#0B1F3A`) rounded frame housing a luminous Sky (`#38BDF8` / `#0284C7`) vertical record-thread with three connected clinical nodes. Replaces the generic `+` square.
- **Voice & Register:** Calm, institutional, trustworthy Arabic-first healthcare portal. Zero promotional clutter, zero AI-slop gradients, zero emoji icons.

## 2. Strict Color System — Navy + Sky Only
**Hard constraint:** ZERO brown, copper, amber, gold, cream, orange, or warm ivory anywhere in the UI.

| Role | Token | Hex | Contrast / Notes |
| --- | --- | --- | --- |
| Deep Navy Surface / Ink | `--navy` / `--mt-ink-primary` | `#0B1F3A` | 15.8:1 on `#FFFFFF` (AAA) |
| Action Navy | `--primary` / `--mt-action-primary` | `#163569` | 11.4:1 on `#FFFFFF` (AAA) |
| Action Navy Hover | `--primary-hover` | `#0F2750` | Deepened press/hover state |
| Sky Primary Accent | `--sky` / `--mt-action-raised` | `#0284C7` | Crisp clinical sky CTA/highlight |
| Sky Accessible Text | `--mt-brand-accent` | `#0369A1` | 5.9:1 on `#FFFFFF` (AA+) |
| Luminous Sky (on Navy) | `--sky-light` | `#38BDF8` | Active indicators & thread nodes on `#0B1F3A` |
| Sky Wash / Surface | `--pale` / `--mt-brand-accent-surface` | `#E0F2FE` | Selected chips, notices, active pills |
| Sky Porcelain Tile | `--mt-tile-surface` | `#F0F7FF` | Specialty tiles (replaces legacy `#F7F3E8` cream) |
| Cool Porcelain Ground | `--mt-surface-ground` | `#F4F8FC` | Page canvas |
| Crisp Card Surface | `--mt-surface-card` | `#FFFFFF` | Primary cards & panels |
| Cool Hairline Border | `--line` / `--mt-border-hairline` | `#D7E3F0` | 1px subtle structural dividers |
| Muted Cool Ink | `--muted` / `--mt-ink-muted` | `#475E75` | 6.5:1 on `#FFFFFF` (AA+) |
| Clinical Success | `--mt-success` / `--mt-success-surface` | `#0E6045` / `#E8F5EF` | Confirmed appointments & verified records |
| Cool Info / Notice | `--mt-warning` / `--mt-warning-surface` | `#0C4A6E` / `#E0F2FE` | Pending/cutoff notices (zero amber/brown) |
| Emergency / Danger | `--mt-danger` / `--mt-danger-surface` | `#B91C1C` / `#FEF2F2` | Strictly reserved for Emergency Card, emergency calls & destructive actions |

## 3. Arabic-First Typography & RTL Rules
- **Font Family:** `IBM Plex Sans Arabic`, with clean fallback `"Segoe UI", Tahoma, Arial, sans-serif`.
- **Arabic Tracking:** Always `letter-spacing: 0` on Arabic headings and body text so cursive ligatures never break.
- **Line Height:** `1.25–1.32` for display headings, `1.6–1.75` for body copy.
- **BiDi Isolation:** All phone numbers, timestamps, booking references (`MT-XXXXXXXX`), and emails wrap in `<bdi dir="ltr">`.
- **Logical CSS:** Use `margin-inline`, `padding-inline`, `inset-inline-start/end`, and `border-start-*-radius` so RTL and LTR mirror accurately.

## 4. Layout, Spacing, Radii & Touch Targets
- **Base Scale:** 4px (`--mt-space-1` through `--mt-space-10`).
- **Radii:** Cards `16px`, controls `10px`, primary pills `999px`.
- **Touch Targets:** All interactive buttons, tabs, and links meet `>= 44px` minimum height (`48px` for primary booking pills).
- **Zero Overflow:** Verified `scrollWidth <= clientWidth` at both `1440px` desktop and `390px` mobile.

## 5. Architecture Rationale (shadcn/ui Fit)
`apps/web` is React 19 + Vite 8 with pure `.jsx` and lightweight custom CSS (`~48 kB`). Rather than forcing a disruptive Tailwind/TypeScript migration, mediTrust adopts shadcn/ui's **semantic CSS token architecture and owned-component model** directly in `styles.css`, `workspace.css`, `care.css`, and `care-components.jsx`. All existing routes, endpoints, and Shared Contract v1 payloads remain untouched.
