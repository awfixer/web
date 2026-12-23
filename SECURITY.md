# Security Policy

## Supported versions

Only the latest commit on the `master` branch is supported. There are no
maintained release branches.

## Reporting a vulnerability

Please report security issues privately — do not open a public issue, and
don't include secrets, tokens, or another person's data in a report.

1. Preferred: use GitHub's private vulnerability reporting on this repository
   (**Security** tab → **Report a vulnerability**).
2. Alternative: email `a@acw.rest` with a short description and
   reproduction steps.

Please include:

- what is affected (URL, route, server function, Medusa endpoint, config, etc.)
- impact and a realistic attack scenario
- steps to reproduce, proof-of-concept, or relevant logs (with secrets redacted)
- any suggested fix or mitigation, if you have one

When testing, use your own account and a local instance where possible. Do not
run destructive tests, access other users' data, or test against production
accounts/infrastructure without permission.

This is a personal project maintained on a best-effort basis; expect an initial
reply within a few days, not an immediate SLA. If a valid report is confirmed,
we'll fix it and credit you unless you prefer to stay anonymous.

## Scope

In scope: the code in this repository (storefront/Worker, `medusa/` backend,
and `studio/` Sanity Studio configuration) and the configuration committed
here.

Out of scope: vulnerabilities in third-party services (Cloudflare, Neon,
Better Auth, Resend, Stripe, Sanity, Medusa, Better Stack, etc.) — report those to
the respective vendor. Also out of scope: reports requiring access to a
production account, leaked secrets that were never committed (rotate them with
the provider and tell us privately if they affect this site), and automated
scanner output without validation.

## Operational note

Secrets belong in ignored environment files (`.env`, `.env.production.json`,
`medusa/.env`) or deployment secret stores — never in git. If you believe a
credential for this project has leaked, rotate it with the provider immediately
and notify `a@acw.rest`.
