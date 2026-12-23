# Contributing to acw.rest

Thanks for taking a look. acw.rest is a personal site maintained on a
best-effort basis, but issues and pull requests are welcome. It is open source
under the [MIT License](./LICENSE), and contributions are accepted under the
same license.

## Before you start

- For anything larger than a typo or small bug fix, open an issue first so we
  can agree on the approach before you spend time on a patch.
- Small, focused pull requests are much easier to review than mixed cleanup +
  feature bundles. Keep unrelated refactors in separate PRs.
- Do not open a public issue for a security problem — follow
  [SECURITY.md](./SECURITY.md) instead.

## Local development

```bash
bun install
cp .env.example .env
# Fill in the required values in .env — env.ts validates them.
bun run dev
```

`bun run dev` runs the Worker in the local Cloudflare runtime with the
storefront on <http://localhost:3000>. The shop backend is optional for most
frontend work; see [medusa/README.md](./medusa/README.md) and
[studio/README.md](./studio/README.md) for those services.

## Checks

Run these before opening a PR:

```bash
bun run test:run       # Vitest: client/jsdom + server/node projects
bun run typecheck      # bun check
bun run lint           # oxlint
```

For UI, routing, head/meta, or CSS changes, also run the audit (it builds the
Worker and starts a local preview, then runs axe-core and Lighthouse; requires
Chromium, or set `CHROME_PATH`):

```bash
bun run audit
```

For changes under `medusa/` or `studio/`, run the checks documented in their
READMEs (at minimum `bun run typecheck` in `studio/` and a production build
or lint in `medusa/`). For changes under `bot/`, run `cd bot && mix precommit`.
CI runs the root tests, typecheck, lint, and build.

## Testing

[docs/testing.md](./docs/testing.md) is the working guide: the TDD loop we
follow (reproduce bugs with a failing test first, add behavior tests with the
change, keep tests unchanged under refactors), recipes per layer, and the
contract tests that pin cross-service seams. Cross-service boundaries
(HMAC envelopes, webhook handlers, external response shapes) have their own
playbook with the seam inventory in [docs/boundaries.md](./docs/boundaries.md)
— when you change one side of a boundary, change and test both sides in the
same commit.

## Project conventions

- Read [AGENTS.md](./AGENTS.md) and [DESIGN.md](./DESIGN.md) first. They capture
  the stack contracts, Solid 2 rules, accessibility requirements, and the design
  language. The radial nav wheel and monochrome/hairline aesthetic are
  intentional; don't introduce one-off colors, radii, shadows, or webfonts
  outside the tokens in `src/App.css`.
- Prefer platform APIs (browser, Web Standards, Cloudflare Workers) over new
  dependencies. If a dependency is needed, explain why in the PR.
- Every route sets a title and meta description via `pageHead()` in
  `src/lib/meta.ts`, and route CSS is imported with `?raw` and mounted through
  `RouteStyles` so the SSR and client cascade stay in sync.
- Keep server-only code behind `server-only` / server functions. Never put
  secrets in `VITE_`-prefixed variables — they are baked into the client
  bundle. Client telemetry calls go through `src/lib/betterstack-client.ts`.
- Add or update tests when behavior changes. Never weaken a test, audit, or
  budget to make a change pass; fix the code (or prove the test was wrong and
  update both). If you change documented behavior or setup steps, update
  `README.md` or `AGENTS.md` in the same PR.
- Don't commit `.env` files, tokens, API keys, production credentials, or
  `audit-results/`. The repo's `.env.example` and `medusa/.env.template` are
  the templates.

## Reporting bugs and requesting features

Open a GitHub issue with the route or component involved, what you expected,
what happened, and steps to reproduce. Screenshots help for visual issues.
Please don't include secrets, tokens, or personal account data in issues or
PRs.

## Contact

- General questions and conduct concerns: `a@acw.rest`
- Security reports: see [SECURITY.md](./SECURITY.md)
