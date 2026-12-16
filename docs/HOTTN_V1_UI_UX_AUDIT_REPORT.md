# HOTTN V1.0 — UI/UX, Mobile & Accessibility Audit Report

**Audit Date:** 2026-12-16  
**Target:** `https://hottn.com/` (evaluated as a first-time non-technical customer)  
**Viewports Tested (Emulated Chrome DevTools):** `360px`, `390px`, `768px`, `1024px`, `1440px`  
**Note:** Emulated browser viewports were used; physical mobile hardware was not tested.

---

## 1. Confirmed UI/UX & Responsive Defects

| ID | Severity | Area | Finding & Customer Impact | Reproduction / Evidence | Recommendation |
| :--- | :---: | :--- | :--- | :--- | :--- |
| **UX-01** | **P1** | Pricing (`/en/pricing`, `/en/platform-pricing`) | No plan cards render between the `Monthly`/`Yearly SAVE 17%` toggle and `Compare all features`; table shows only feature names with zero plan columns or prices. Customers cannot evaluate or pick a plan. | Visit `https://hottn.com/en/pricing` & `/en/platform-pricing` | Seed/publish active plans for default tenant & platform pricing table |
| **UX-02** | **P1** | Mobile Navigation (`360px`, `390px`) | Below `768px`, `Courses`, `Features`, `Pricing`, and `For Creators` vanish from the navbar with **no hamburger/drawer menu**. Mobile visitors cannot reach core pages from the header. | Emulate `390x844` or `360x800` on `/en` | Add mobile drawer/sheet menu button in public header below `md` |
| **UX-03** | **P2** | Tamil Mobile Header (`390px`) | On `/ta` at `390px`, wide CTA `"இலவசமாகத் தொடங்கு →"` causes `"LMS Platform"` to wrap onto 2 lines and the shopping cart icon overlaps `"Platform"`. | Visit `https://hottn.com/ta` at `390px` | Shorten mobile CTA / hide brand subtitle or collapse nav into drawer |
| **UX-04** | **P2** | Tablet Header (`768px`) | On `/en` at `768px`, `"LMS Platform"` and `"For Creators"` wrap onto 2 lines tightly against the cart icon. | Visit `https://hottn.com/en` at `768px` | Increase breakpoint for inline nav links from `md` (`768px`) to `lg` (`1024px`) |
| **UX-05** | **P2** | Locale Switching & Links (`/es`, `/ta`) | Clicking `Cursos` on `/es` navigates to `/en/courses` (silently resetting language to English). `/ta` footer & `<title>` are untranslated English; `/es` footer mixes Spanish & English. | Visit `/es`, click `Cursos`; inspect `/ta` footer | Use locale-aware `Link` from `@/i18n/navigation` & complete `ta`/`es` footer keys |
| **UX-06** | **P2** | Admin BI Discoverability | `/dashboard/admin/reports` (Education BI) has **no link** in the admin sidebar, making it invisible to Academy Admins. | Inspect `components/app-sidebar.tsx` | Add `Reports & BI` link in admin sidebar or surface BI card in `/analytics` |
| **UX-07** | **P3** | Homepage Feature Card #2 & CTAs | Feature card `"Payments that work where cards don’t."` has a heading with no body description (unlike the other 4 cards). 4 separate links share identical text `"Compare all plans"` with different destinations. `"Book Demo"` in CTA links to `/`. | Inspect `/en` homepage cards & `call-to-action.tsx:15` | Add description to card #2, differentiate CTA labels, point `"Book Demo"` to `/contact` |
| **UX-08** | **P3** | Empty Marketplace & Login Polish | `/en/courses` shows `0 of 0 approved courses` to first-time visitors; `/en/auth/login` lacks a header/logo/"Back to home" link and labels `"Email"` while placeholder says `"Email or username"`. | Visit `/en/courses` and `/en/auth/login` | Add back-to-home link & clarify label on login; seed demo public courses |

---

## 2. Accessibility Findings
- **Automated Lighthouse Snapshot (`/en`):** Scored **100** on Accessibility, Best Practices, SEO, and Agentic Browsing (36/36 passed).
- **Manual Accessibility Gaps Found:**
  1. `/en/courses`: Filter `<select>` controls (`Difficulty Level`, `Duration`, `Subject Area`) use plain text labels above them instead of programmatic `<label for>` or `aria-label`.
  2. `/en/offline`: Nests a `<button>` inside an `<a>` tag (`link "Back to home"` → `button "Back to home"`), which is invalid interactive HTML nesting.
  3. `/ta` & `/es`: Cart icon button `aria-label="View Shopping Cart"` is hardcoded in English.
  4. `/en`: 4 links share identical accessible name `"Compare all plans"` pointing to different URLs.
