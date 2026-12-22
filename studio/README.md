# acw Studio (Sanity)

Sanity Studio for Noise and the synced Medusa product mirror. Project
`dsjkd3nk`, dataset `production`.

## Development

```bash
cd studio
bun install
bun run dev       # http://localhost:3333
bun run typecheck
```

Localhost CORS origin `http://localhost:3333` is allowed on the Sanity project.
The deployed Studio at `https://s.acw.rest` has its own CORS origin (with
credentials).

## Build and deploy

The Studio is served as an assets-only Cloudflare Worker (`acw-studio`) with no
Worker script, so requests never consume Worker request quota and the upload
reports `Total Upload: 0.00 KiB`:

```bash
cd studio
bun run build          # writes dist/ (Sanity SPA + static assets)
cf deploy ./dist       # deploys acw-studio to https://s.acw.rest
```

`s.acw.rest` is attached to the same Cloudflare Access application (`acw admin`)
as `a.acw.rest`, so only Cloudflare account members or holders of the Worker
service token can load the Studio.

The build keeps Sanity/Vite's default chunk splitting and lazy-loads Studio
tools; it does not use `manualChunks` (that produced larger initial chunks).

## Schema

Types live in `schemaTypes/`:

- `post` — Noise posts with title, slug, kicker, dek, `publishedAt`, author,
  cover image, tags, `featured`, `membersOnly`, `sponsored`, and a custom body
  (Portable Text blocks, image blocks, product embeds, sponsored-links widgets,
  pull quotes, yells).
- `noiseSettings` — singleton (`_id` `noiseSettings`) controlling the
  `loginGating` flag and message, masthead tagline, and the default sponsored
  links widget shown on `/noise`.
- `legalPage` — legal documents listed at `/legal` and rendered at
  `/legal/<slug>` (title, slug, dek, last-updated date, optional sort order,
  rich body).
- `page` — marketing/product pages rendered only at direct links
  `/pages/<slug>` (title, slug, kicker, dek, last-updated date, optional cover
  image, rich body). `/pages` itself redirects to `/shop`; product cards in the
  body link to the purchase pages under `/shop/item/<handle>`.
- `product` — read-only mirror of Medusa products (`_id`
  `medusa-product-<medusaId>`), written by the Medusa sync. Do not hand-edit.
- `productEmbed`, `sponsoredLink`, `sponsoredLinks`, `pullQuote`, `yell`,
  `imageBlock` — reusable object types shared by posts, legal pages, and
  marketing pages (`content.ts` defines the shared body field).

Schema changes ship in the Studio bundle after `bun run build`. To also update
the Content Lake schema manifest (used by Sanity tooling/MCP validation), run
from `studio/` with a token that has `deployStudio` or `deploySchema` access
(e.g. a `developer` robot token):

```bash
SANITY_AUTH_TOKEN=<token> ./node_modules/.bin/sanity schemas deploy --workspace default
```

## Content model for the site

The storefront reads published documents directly from the public dataset over
GROQ (`src/server/noise.ts`). Product data flows one way from Medusa into
`product` documents; the storefront still links product cards to Medusa's
`/shop/item/<handle>` pages and keeps Medusa authoritative for prices and cart.
