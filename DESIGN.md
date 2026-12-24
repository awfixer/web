# DESIGN.md — acw design language

This file is the contract for every visual change on acw.rest. It was extracted
from the radial navigation wheel (`src/components/Nav.tsx` and its styles in
`src/App.css`) — the reference component for the whole site. Read this before
changing any page, component, or stylesheet.

- **Mood:** modern, sharp, funky, weird, distinctly acw. Technical-spec-sheet
  meets underground newspaper. Quietly confident, never corporate.
- **Platform:** browser-first. HTML and CSS first; JavaScript only for
  behaviour the platform does not provide.
- **Anti-AI:** no AI-slop or "tasteful AI" clichés. Every visual choice must
  trace back to the nav, the content, or the platform. See
  [Avoid](#avoid-the-ai-tell-list).

## The nav is the source

The nav does a lot with almost nothing. Copy its moves, not just its colors:

- Pure black/white inversion, plus `mix-blend-mode: difference` on the fixed
  `acw` mark.
- One square button, one three-dot menu icon, one X, one eight-point asterisk
  star, concentric circles, a radial wheel, a single indicator dot. Geometry is
  the decoration.
- Hairline `1px` rules as layout: headers are bars, footers are segmented
  cells, panels share borders instead of floating apart.
- Monospace chrome and display type next to Times-style serif reading prose.
  Micro labels are uppercase and tracked. That is deliberate
  (`avoid-ai-design-ignore: SD4`), but keep them for rails, meta, controls,
  and numbering — not on every sentence.
- Native browser motion: `<dialog>.showModal()`, `@starting-style`,
  `allow-discrete`, `clip-path` reveals, pointer capture drag, and
  `document.startViewTransition()` for the theme toggle.
- Tiny, lowercase, human voice (`acw`, `who is acw`, `yelling at the
  interwebs`) with no marketing gloss.

## Tokens

Defined in `:root` in `src/App.css`. Use tokens; never raw color literals.

### Color

| Token | Role |
| --- | --- |
| `--background` / `--foreground` | Pure inverted canvas and ink via `light-dark()`. |
| `--foreground-soft` | Secondary copy, meta, labels; AA contrast on both canvases. |
| `--border-soft` | 1px hairlines around panels, inputs, rows, media. |
| `--chip` | Subtle hover/selected wash from `color-mix()`. |
| `--auth-error` | The only chromatic token. Errors and destructive actions only. |

- **No accent colors, no gradients, no glows, no drop shadows.**
- Theme is dark by default; `html.light-mode` / `html.dark-mode` flip
  `color-scheme`, and `light-dark()` resolves every token. `src/theme.js` is
  inlined into `<head>` by `src/Document.tsx` and applies the stored preference
  before first paint; `Nav.tsx` toggles it with a native circular View
  Transition. `src/Document.tsx` also inlines the minified global stylesheet plus the
  matched route's stylesheet from `src/styles/` (`virtual:document-assets`) so
  there are no render-blocking CSS/theme requests; the client bundle receives
  empty strings and `<RouteStyles>` injects a route's sheet once on SPA
  navigation. Keep page-specific rules in `src/styles/<route>.css` and shared
  rules in `src/App.css`.
- Images are monochrome (`filter: grayscale(1)`) inside bordered frames and
  may return to color on hover. Color is never needed to read the UI.
- Selection is inverted: `::selection { background: var(--foreground);
  color: var(--background); }`.

### Type

- `--font-mono`: system monospace stack. Use for chrome, labels, controls,
  numbers, metadata, display headlines, buttons, inputs, tags.
- `--font-serif`: Times New Roman / Times / Georgia. Use only for long-form
  reading: article prose, deks, excerpts, ledes, product descriptions, legal
  and marketing body copy. Never load a webfont.
- **Display:** mono, weight 800–900, uppercase where authored, tracking
  `-0.05em` to `-0.075em`, line-height `0.8–0.9`, `clamp()` fluid sizing,
  optional `-webkit-text-stroke`. Examples: home `acw`, `Noise`, `Legal`,
  `Curated Consumerism`, `ACW's doohickeys`, section titles.
- **Micro:** `.caps` + small mono sizes, `letter-spacing: 0.14em–0.22em`, used
  for rails, eyebrows, counts, dates, tags, table heads. `.etec` is the
  17px/0.14em variant used by the toolbar label.
- **Reading:** serif, `1.8rem–2.15rem` body, `line-height: 1.6`,
  `text-wrap: pretty` on paragraphs, `text-wrap: balance` on headings, max
  measure ~`72rem` (`~65ch`). The first paragraph of a Noise dispatch gets a
  drop cap on desktop (not document sheets or places).
- Other rules: `text-transform: uppercase` only for micro/display; no
  letter-spacing on serif; no italics on monospace; no text shadows. Long
  multi-line Pod headlines use `text-wrap: pretty` instead of `balance`:
  balancing them was a measurable mobile layout cost, and `pretty` still
  avoids orphans.

### Geometry & layout

- **Corners:** `border-radius: 0` on rectangles, cards, panels, inputs,
  buttons, tags, media. Circles (`50%`) are reserved for dials, dots,
  indicators, avatars, and round arrow controls. Nothing in between (no
  pill shapes, no `0.75rem` rounded inputs).
- **Lines:** 1px solid hairlines everywhere; 3px `double` rules under
  mastheads; 1px dividers between equal grid cells (drawer footer bars are the
  pattern).
- **Depth:** flat. No `box-shadow`, no blurred glass cards, no translucent
  gradients. `backdrop-filter` is allowed only where something genuinely sits
  over live content: the nav toolbar and modal dialog/backdrop.
- **Icons:** inline SVG with 1.4–1.6 stroke, square caps, or CSS geometry
  (square, dots, star, crosshair). Never emoji, icon fonts, or icon libraries.
  The shared up-right arrow lives in `src/components/Arrow.tsx`; do not paste
  `↗` glyphs into JSX.
- **Page shell:** one `<main>` per route; fixed nav overlays the top. Content
  starts at `13rem` top padding (`11rem` on mobile) and ends at `10rem`
  (`8rem` mobile) so the toolbar never covers content. Standard gutters are
  `2rem` (`1.6rem` mobile). Page widths: `128rem` standard pages, `96rem`
  documents, `72rem` prose. Long-form content centers.
- **Masthead pattern:** micro kicker/rail → giant mono display title →
  optional serif lede (max ~56ch) → double rule. Used by Curated Consumerism,
  places, doohickeys, legal, noise, index, account, cart, docs.
- **Row/list pattern:** numbered mono index in a left gutter, content stack
  (meta rail, serif/mono title, serif excerpt, tags), round arrow control at
  right. Hover inverts the round arrow and shifts the title slightly — no
  lift, shadow, or scale.
- **Badges/tags:** sharp 1px rectangles or plain bracketed text
  (`[Sponsored]`). No pill radius. Test-item badges stay explicit and readable.
- **Numbers:** zero-padded `01`, `02` in minted mono for indexes; step numbers
  on home/places lists are part of the nav's `1. Home` language.

### Motion

- Tokens: `--ease-move: cubic-bezier(0.2, 0.8, 0.2, 1)`,
  `--ease-fade: ease`, `--ease-out-quart`, `--dur-move: 0.55s`,
  `--dur-fade: 0.35s`.
- Motion is mechanical and functional: rotation, `clip-path` reveals,
  arrow slides, border/color inversions, native View Transitions. No springy
  bounce, no perpetual floating, no hover-lift-the-card reflex.
- **View Transitions API** is the default for theme changes (circular reveal
  from the square toggle) and SPA route changes (`defaultViewTransition` in
  `src/router.tsx`, top-down sheet reveal in CSS). Keep the nav fixed during
  page transitions.
- **Scroll-driven CSS** (`animation-timeline: scroll(root)`) draws the 2px
  reading progress bar on Noise posts; wrap in
  `@supports (animation-timeline: scroll())`. No scroll event JS listeners.
- **Reduced motion:** every autonomous animation and transition is disabled or
  shortened under `@media (prefers-reduced-motion: reduce)`. Theme toggle and
  nav drag fall back to instant state changes.
- Decorative motion must be rare and subject-specific. The home dial ticks and
  auth wheel ring may rotate slowly or respond to hover; everything else stays
  still.

## Browser-first policy

**Write HTML and CSS first. Add JavaScript only for what browsers do not
provide.** Feature-detect, prefer progressive enhancement, and accept graceful
degradation over polyfills or dependencies.

Use these native capabilities instead of custom JS:

- `<dialog>` + `.showModal()` for modal overlays (nav drawer), with
  `::backdrop`, `inert` on the hidden pane, and `@starting-style` +
  `transition-behavior: allow-discrete` for entry/exit.
- Popover API (`popover`, `popovertarget`) or `<details>`/`<summary>` for
  non-modal transient UI and disclosures before writing a custom toggler.
- `<search>` for search landmarks, `<time datetime>` for dates, `<dl>` for
  spec sheets/colophons, `<figure>`/`<figcaption>` for captioned media.
- View Transitions API for theme and route changes (already wired in Nav and
  TanStack Router). Respect `prefers-reduced-motion`.
- CSS scroll-driven animations (`animation-timeline: scroll()`, `view()`)
  guarded with `@supports`, for progress and scroll-linked effects.
- `light-dark()` + `color-scheme` for theme tokens; `color-mix()` for washes;
  `:has()`, `:user-invalid`, `:focus-visible`, container queries, `@property`,
  `::details-content` + `interpolate-size: allow-keywords` where useful.
- CSS `clamp()`, `min()`, `max()`, `dvh`, `text-wrap: balance/pretty`,
  `aspect-ratio`, CSS grid for layouts. Native scrollbars themed with
  `scrollbar-color`; never hide them globally.
- Pointer Events with `setPointerCapture` for dragging (nav wheel), not
  mouse/touch pairs.

JavaScript is justified for: the nav wheel rotation/drag math and route sync,
theme preference persistence, auth and cart mutations, debounced shop search
requests, Turnstile loading, and Better Stack telemetry. It is not justified for decorative
mouse-follow glows, fake window backgrounds, custom scrollbars, or scroll
observers that CSS can replace.

**Browser support:** baseline widely available features are safe. Newer
features (View Transitions, scroll-driven animations, `@property`,
`interpolate-size`) are adopted as progressive enhancements with no
polyfill; core layout, navigation, reading, auth, and commerce must work
without them. No new dependencies for UI effects.

## Page map

| Page | Pattern |
| --- | --- |
| `/` Home | Typographic poster: giant `acw`, CSS-only rotating tick dial, index / llms.txt links. |
| Nav (all pages) | Native dialog wheel, fixed blend wordmark, floating glass toolbar. Source of truth. |
| `/doohickeys` | ACW's doohickeys: spec card with sharp CSS wireframe grid preview that snaps on hover; no rounded card, glow, or shadow. |
| `/places`, `/places/:slug` | Numbered ledger; document sheet with rail, display title, serif prose. |
| `/noise`, `/noise/:slug` | Broadsheet masthead, featured dispatch, numbered rows, reading progress bar, drop-cap prose, shared rich blocks. |
| `/pod`, `/pod/:slug` | `[the podcast]` broadsheet: bracketed mono masthead and section titles, monochrome redaction wipe, hairlines, inverted premise/trailer panels, numbered episode ledger, CSS document specimens (a clause and a signature block — no photographs, so nothing pretends to be evidence), serif reading copy. Episode sheet uses a spec `<dl>`, the episode's docket, native audio when present, and hairline previous/next cells. |
| `/things` (Curated Consumerism), `/things/item/:slug`, `/cart` | Spec-sheet catalog cards and ledger cart; product media framed, grayscale, sharp controls. |
| `/login`, `/signup` | Sharp split panel; form left, static radial wheel poster (reusing `navItems`) right. No fake profile cards, orbits, or glow. |
| `/account` | Hairline panel grid with segmented headers and shared form/button primitives. |
| `/legal`, `/legal/:slug` | Ordered legal index; document sheet shared with marketing pages. |
| `/pages/:slug` | Direct-link product/marketing sheet with cover, rich body, product cards. `/pages` 302s to `/things`. |
| `/who` | Broadsheet profile sheet with multi-column prose on wide screens. |
| `/index` | Human-readable llms.txt ledger; same numbered rows and round arrows. |
| `/credits` | Colophon spec sheet using `<dl>` rows. |

## Avoid (the AI tell list)

These are banned unless the brief explicitly asks for them:

- Purple/blue or any gradient text/backgrounds, glows, neon accents, acid-green
  on near-black, cream + terracotta, slate-blue dashboards.
- Glassmorphism cards, blurred floating panels, rainbow borders, heavy drop
  shadows, hover-lift on every card, scale-on-hover tiles.
- Rounded-card grids, pill-shaped badges/buttons/inputs, untouched shadcn-like
  surfaces, three identical icon cards, centered hero over card row.
- Fake browser/OS windows, floating fake profile/dashboard cards, orbiting
  rings, decorative crosshairs-as-pseudo-content without purpose, animated
  gradients, mouse-follow radial spotlights.
- Tracked all-caps labels used on every element (allowed for nav-language
  rails/meta, `avoid-ai-design-ignore: SD4`), emoji as icons, middle-dot
  `A · B · C` meta strings (use `/` or hairline rails), decorative `01 / 02 / 03`
  when entries are not real sequence, generic marketing verbs ("elevate",
  "seamless", "unlock").
- Vague error copy ("Something went wrong"). Say what failed and what to do.
- Webfont imports, icon libraries, animation libraries, CSS frameworks.

If a page starts to look like a template, delete decoration until the type,
rules, and content carry it.

## Accessibility & semantics

- One `<h1>` per page; sequential headings; landmarks (`header`, `nav`, `main`,
  `aside`, `footer`); buttons for actions, links for navigation.
- Visible `:focus-visible` outline (2px solid foreground, offset) on every
  interactive element; never remove focus rings.
- Contrast: body/soft copy meets AA in both themes. Error state uses text and
  border, not color alone.
- Hit targets: controls at least `4.4rem` tall (`5rem` on coarse pointers).
- Icons are `aria-hidden`; icon-only buttons carry `.sr-only` text or
  `aria-label`. Decorative dials/frames are hidden from AT.
- Respect `prefers-reduced-motion`, `prefers-contrast`, and `inert` for hidden
  panes. Keep native semantics for form inputs (`autocomplete`, `inputmode`,
  `:user-invalid`) and dialogs.

## Voice

- The mark is lowercase `acw`. Copy is terse, lowercase-biased, dry, and
  human — "yelling at the interwebs", "making stuff for the love of the game",
  "nothing on file".
- Labels are plain nouns or the given page name: `Index`, `Noise`, `Legal`,
  `Curated Consumerism`, `Cart`.
- Empty states say what is missing and how to add it (e.g. create a post in
  Studio). Error states name the operation and the recovery step.
- No exclamation marks, no corporate apologies, no fake social proof.

## Keep this contract true

- New UI patterns get added to this file and built from the tokens and shared
  classes in `src/App.css`; do not invent one-off colors, radii, or shadows.
- If a browser feature is added, add the feature detection/fallback note here.
- When in doubt, open the nav and copy what it would do.

## Subdomains, bot status page, and Discord

- **accounts.acw.rest** — minimal auth shell (`AuthChrome` in
  `src/components/AuthChrome.tsx`): a fixed hairline bar with the lowercase
  `acw` mark, an `accounts` label, a link back to `acw.rest`, and the square
  theme toggle. No radial wheel. The existing AuthPage/MfaPage/DevicePage/
  OneTimeTokenPage split-panel and poster compositions keep their tokens and
  zero-radius controls.
- **dash.acw.rest** — the merged dashboard reuses the site's radial wheel
  (`<Nav variant="dash" />`, 9 sections at 40°: Overview, Shop, Subscriptions,
  Connections, Bot, Notifications, Security, Developer, Admin), toolbar, acw
  mark, theme toggle, drawer, and info pane. Drawer links point back to
  acw.rest. Pages use the `account.css` panel grid, the `shop-header` masthead
  pattern, `caps` micro labels, zero radius, and hairlines. New panels
  (`ConnectionsPage`, `BotPage`, `DashOverviewPage`) use only existing tokens
  and the `account-*`/`dash-*` classes — no accent colors, shadows, or new
  radii. `SubscriptionsPage` follows the same contract: a three-column plan
  grid that collapses to one column, mono prices, hairline plan cards, a
  native `<fieldset>` radio group for store credit vs. saved card, inline
  cancellation confirmation, and a bordered recovery panel for failed payments;
  selected plan cards change border weight, not color.
- **verify.acw.rest** — public Discord Linked Roles verification flow in the
  minimal auth shell (`AuthChrome` label `verify`). One hairline panel holds a
  mono kicker, a serif display headline, a serif lede, numbered hairline
  steps, and primary/secondary rectangular buttons; result states reuse the
  same panel with a status/alert message. No wheel, accents, shadows, or new
  radii; styles live in `src/styles/verify.css`.
- **Bot status page** (`bot/priv/static/assets/app.css`, checked in) mirrors the
  same contract without a build step: `light-dark()` tokens, hairline ledger
  rows, mono display next to a serif lede, square theme toggle, bracketed
  `[bot] kingdombot` micro label. No webfonts, no icon libraries beyond inline
  SVG geometry, no rounded cards or shadows.
- **Discord embeds/messages** — no embed color strip (monochrome), bracketed
  mono labels in backticks (`[track]`, `[album]`, `[artist]`, `[episode]`,
  `[pong]`, `[status]`, `[not linked]`, `[expired]`, ...), terse acw voice.
  Spotify attribution icon stays per Spotify's Design Guidelines.
