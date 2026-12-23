# Testing guide (for agents)

This is the expanded working guide behind the "Testing memo" in `AGENTS.md`.
The memo is the contract; this file is the manual. Read this before writing or
changing tests, then read the framework guidance it points at — the
node_modules skills are the source of truth, this file must never contradict
them.

## The enforcement ladder

Every layer below is executable and must stay green. Lower layers are fast and
cheap; higher layers are slow and thorough. Run the cheapest layer that can
catch your change, and the full battery before you claim done.

| Layer | Catches | Command | Speed |
| --- | --- | --- | --- |
| Typecheck | hallucinated APIs, wrong shapes, missing exports | `bun run typecheck` | seconds |
| Lint | style drift, obvious footguns | `bun run lint` | seconds |
| Unit / component tests | behavior regressions, mapped edge cases | `bun run test:run` | ~a minute |
| Diagnostics budgets | reactive-graph waste (reruns, holds, fan-out) | same run, via `captureArtifact` | in the tests |
| A11y fixtures | component-level axe violations | in the tests (`src/test/a11y.ts`) | in the tests |
| Browser audit | contrast, layout, focus, CLS/LCP/TBT on every route | `bun run audit` | minutes |
| CI | all of the above on push | `.github/workflows/ci.yml` | per push |

## The TDD loop, adapted to this repo

**For every bug:** reproduce with a failing test first. Write the smallest test
that fails for the right reason, watch it fail, then fix the code. The test
stays as the regression guard. Do not fix first and backfill the test — the
backfilled test usually encodes the bug's final state, not its cause.

**For every new behavior:** add the test in the same change as the code, and
keep the suite green at every step you would be comfortable pushing. A feature
without a test is not done.

**For every refactor:** the tests are the spec. They must pass *unchanged*.
If you find yourself editing a test to make a refactor pass, stop: either the
test was testing implementation (rewrite it as behavior first, then refactor),
or the refactor changed behavior (then it is not a refactor).

Commands:

```bash
bun run test                 # watch mode while iterating
bun run test:run             # full run (CI parity)
bunx vitest run --project server src/server/bot.test.ts        # one file
bunx vitest run -t "botApi envelope"                           # one suite
bun run test:run -- --coverage src/lib/markdown.ts             # targeted coverage
```

Red → green → refactor works against the *whole* suite, but iterate against
the single file until green, then run the full battery (see "Verify before
claiming done" in `AGENTS.md`).

## Where tests live (and why)

Two Vitest projects, both defined in `vite.config.ts`:

- **`client`** (jsdom): `src/**/*.test.tsx` and `src/lib/**/*.test.ts`.
  Components and pure lib helpers. `vitest-setup.ts` registers jest-dom
  matchers, the `@solidjs/diagnostics` matchers, and an `afterEach` that
  unmounts trees and resets document-level state (theme classes, head
  mutations, storage) because `globals: false` disables Testing Library's
  auto-cleanup.
- **`server`** (node): `src/server/**/*.test.ts`. Server runtime code against
  the real server build of `@solidjs/web`, with two aliases:
  - `virtual:solid-env/server` → `vitest-env-server-stub.ts` — a live proxy
    over `process.env`, so tests set env per test.
  - `cloudflare:workers` → `vitest-cloudflare-workers-stub.ts` — tracing stub,
    since Node has no Workers runtime.

**Placement rule:** modules that read `virtual:solid-env/server` can only be
imported where that virtual module resolves — the server project. If such a
module lives in `src/lib` (e.g. `src/lib/medusa.ts`, `src/lib/hmac.ts`), its
test still goes in `src/server/<name>.test.ts` and imports it
(`src/server/account-envelope.test.ts` is the worked example;
`src/server/medusa-provision.test.ts` mocks the SDK at its import seam the
same way). Do not add a client-project alias to "make it work"; the split is
deliberate.

Do not invent a third project. If something genuinely cannot be tested in
either, that is a design problem in the code, not a config problem.

## Recipes by layer

### Lib unit tests (`src/lib/*.test.ts`)

Test the public function, not the private helper. Assert behavior: mapped
output, error views, canonical strings. Existing exemplars: `money.test.ts`
(formatting edges), `hosts.test.ts` (every surface + redirect), `support-email.test.ts`
(quote-stripping/auto-reply parsing edge cases).

### Component tests (`src/**/*.test.tsx`)

- `render(() => <Component />)` — a **function**, so Solid creates a reactive
  owner inside the test's scope.
- Query by accessible role/label; assert visible text and state. Never assert
  signal values, effect counts, or DOM shape the user cannot perceive.
- After any event that writes state, call `flush()` before asserting. `flush()`
  does not wait for async work — `await` async queries or use `resolve(fn)`.
- Link/nav components: wrap in `TestRouter` from `src/test/router.tsx` (a real
  minimal TanStack router — no app mount needed).
- Add `expectNoAxeViolations` (from `src/test/a11y.ts`) for any non-trivial
  rendered fixture — it is cheap and catches missing labels/roles early.
  Layout/contrast rules remain the browser audit's job.
- Exemplars: `AppLink`/gates via TestRouter, `AccountPanels.test.tsx`
  (data/empty/error/action + axe in one file), `AuthPage` HIBP states.

### Server tests (`src/server/*.test.ts`)

- Drive the **real runtime cycle**: `createRequestEvent(request)` → handler
  inside `provideRequestEvent(event, fn)` → `commitEventResponse(response,
  event)`, carrying `Set-Cookie` from one request into the next
  (`session.test.ts` is the reference). Do not replace the request event with
  a plain object.
- Env-reading modules: set `process.env`, `vi.resetModules()`, dynamic-import
  the module (`session.test.ts` `loadSession`, `bot.test.ts` `loadBot`). The
  env stub is a live proxy, so values read at *access* time honor per-test
  changes.
- Outbound HTTP: stub `globalThis.fetch` with `vi.stubGlobal("fetch", mock)`
  and clean up with `vi.unstubAllGlobals()`. When a function accepts a
  `fetchImpl` parameter (e.g. `pingHeartbeat`), prefer passing the mock
  directly.
- Never open sockets. Any "network" a unit test needs is a stubbed fetch.
- Clean up env in `afterAll`/`afterEach` — process env leaks across files in
  the same worker.

### Diagnostics budgets (reactivity as a spec)

Wrap the scenario in `captureArtifact` from `@solidjs/diagnostics` and assert
with the registered matchers: `toHaveNoDiagnostics`, `toHaveDiagnostic`,
`toStayWithinRerunBudget`, `toHaveNoWaste`, `toHaveNoSilentHolds`,
`toStayWithinHoldBudget`, `toStayWithinBudget`. Name scopes
(`createMemo(fn, { name: "visible" })`) so artifacts are readable. A bracketed
diagnostic code is a defect: look it up in
`node_modules/solid-js/skills/reactivity-diagnostics/SKILL.md`, fix the cause,
never suppress (`untrack`, swallowing `NotReadyError`). When you optimize
something, convert the measured win into a budget in the nearest test so the
win cannot silently regress. `Counter` diagnostics budget is the exemplar.

### Boundary contract tests

Cross-service envelopes are pinned by tests that live **next to the producer**
and mirror the consumer's verifier with an independent implementation:

- `src/server/bot.test.ts` — Worker → bot (`botApi`) envelope:
  `timestamp\nmethod\npath\ndiscordId` + `\n<sha256(body)>` when a body is
  present. Consumer: `bot/lib/kingdombot_web/plugs/bot_service_auth.ex`
  (+ `Kingdombot.BotApi.verify_request/6`).
- `src/server/account-envelope.test.ts` — Worker → Medusa account envelope:
  `timestamp\nmethod\npath\naccountId\nemail\n<sha256(exact body bytes)>`.
  Consumer: `medusa/src/api/store/account/middlewares.ts`
  (`verifyAccountSignature`, 120 s clock skew, `preserveRawBody`), whose own
  jest suite is `medusa/src/api/store/account/middlewares.test.ts`
  (`cd medusa && bun run test:unit`).
- `src/server/support-webhook.test.ts` — Resend → Worker inbound webhook:
  Svix-style signature headers (`svix-id`/`svix-timestamp`/`svix-signature`),
  tampered body, wrong secret, stale replay, and fail-closed 503. Consumer:
  `standardwebhooks` (via the `resend` package) in
  `src/server/support-inbound.ts`.

Rules for contract tests:

1. Compute the expected signature with **node:crypto directly** — never with
   the production helper. A contract test that shares code with the thing it
   tests verifies nothing.
2. Assert the canonical string, the headers, the exact body bytes, and the
   failure modes (unconfigured → fail closed, stale timestamp, tampered body,
   non-ok mapping).
3. When the contract changes, both sides and both test suites change in the
   same commit, and the deploy-coupling note in `AGENTS.md` moves with it.
4. The consumer side has its own suite (`bot/test/kingdombot_web/controllers/api/bot_controller_test.exs`
   signs envelopes with `:crypto`; `medusa/src/api/store/account/middlewares.test.ts`
   does the same for the Medusa middleware). A contract is not done until both
   ends are pinned.
5. A contract test may test production code paths it does not own — that is
   the point. It is never "testing someone else's code"; it is testing the
   seam.

### Audits as executable specs

`bun run audit` builds the Worker and runs `scripts/audit.mjs`: axe on every
route in both themes plus interactive states, Lighthouse with the budgets in
`AGENTS.md`. The audit is the source of truth for layout/contrast/perf; a
component fixture cannot replace it. If your change touches UI, routing,
head/meta, CSS, dialogs, or forms, run at least `bun run audit:a11y`.
Performance work: measure the production build with the audit, then decide.

## What to add with every change

| Change type | Required tests |
| --- | --- |
| Bug fix | Failing test first (reproduction), kept as regression test |
| New behavior/feature | Unit or component test through the public API |
| Cross-service envelope change | Contract test on producer (this repo) + consumer (`bot/` ExUnit) updated together |
| External response shape (Stripe/Resend/Sanity/Medusa) | Extend the mapper's test with the new shape and a malformed variant |
| Reactive/perf change | Diagnostics budget in the nearest suite + audit numbers before/after |
| UI/CSS/route change | Component test + `expectNoAxeViolations` + full a11y audit |
| Migration/schema/env change | Test the accessor/validation layer (`env.ts`-style validation, drizzle schema shape) where the project allows it |

## Hard rules

- **Fix code, not tests.** Never weaken a test, budget, or audit to get green.
  If a test encodes wrong behavior, prove why, fix code and test together, and
  note the reason in the change.
- **No network in unit tests.** Stub fetch. The only legitimate "network" is
  the audit's local browser.
- **No snapshot-the-world.** No `toMatchSnapshot` of full DOM/output blobs;
  assert the specific behavior you changed.
- **Behavior, not internals.** No asserting private state, module internals,
  or compiled output when public behavior gives the same evidence.
- **One behavior per test.** Name tests as behavior ("binds the SHA-256 of the
  exact body bytes into a POST signature"), not as method names.
- **Extend, don't fork.** Add to the nearest existing suite rather than
  creating a parallel one; a new file is justified when it pins a distinct
  contract (as the two contract suites do).
- **Leave the suite fast.** If you add a slow test, say so in the PR and have
  a reason.

## Gear reference

- `vitest-setup.ts` — jest-dom + diagnostics matchers + per-test cleanup.
- `src/test/router.tsx` — `createTestRouter`/`TestRouter` for link/gate tests.
- `src/test/a11y.ts` — `expectNoAxeViolations` (component fixtures; jsdom
  cannot evaluate contrast/landmarks — those stay in the audit).
- `src/test/otlp-decode.ts` — decodes OTLP protobuf for telemetry tests.
- `vitest-env-server-stub.ts` / `vitest-cloudflare-workers-stub.ts` — the two
  test aliases (do not import these directly; the aliases resolve them).

## Framework sources of truth

Read these before writing tests or diagnosing failures — they change with the
framework, this file does not:

- `https://docs.solidjs.com/guides/testing.md`
- `node_modules/@solidjs/testing-library/README.md`
- `node_modules/@solidjs/diagnostics/skills/agent-loops/SKILL.md`
- `node_modules/solid-js/CHEATSHEET.md`
- `node_modules/solid-js/skills/reactivity-diagnostics/SKILL.md`
