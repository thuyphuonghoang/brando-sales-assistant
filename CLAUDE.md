# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

BRANDO Sales Assistant — internal Next.js 16 app (App Router, TypeScript, Tailwind v4, shadcn/ui on **Base UI**, not Radix) backed by Firebase Auth + Firestore and Google APIs. UI text is Vietnamese with full diacritics. Setup/deploy details and Google Sheets formats are in README.md.

## Commands

On this Windows machine Node/Java may not be on PATH in Git Bash: prefix with
`export PATH="/c/Program Files/nodejs:/c/Program Files/Microsoft/jdk-21.0.13.21-hotspot/bin:$PATH"`.

- `npm run emulators` + `npm run dev` — local dev against Auth/Firestore emulators (`.env.local` from `.env.example`, `GOOGLE_MODE=mock`).
- `npm test` — Vitest unit tests (`tests/unit`). Single test: `npx vitest run tests/unit -t "<name>"`.
- `npm run test:rules` — Security Rules tests in `tests/rules` (spawns Firestore emulator).
- `npm run test:e2e` — Playwright acceptance tests (spawns emulators + `next dev -p 3100`). Single: `npm run test:e2e -- -g "<name>"`.
- `npm run typecheck`, `npm run lint`, `npx next build`.

Local login: with `NEXT_PUBLIC_USE_EMULATORS=true` the login page shows an "Đăng nhập thử" form that signs in any email via the Auth emulator. Emails in `ADMIN_EMAILS` get the admin role on first login only (later role changes go through `/admin`). When `catalog/meta` is missing (fresh emulator, new project), `AppShell` calls `POST /api/catalog/ensure` after login and any signed-in user triggers the first sync; later refreshes stay admin-only ("Đồng bộ lại"). E2E helpers for this live in `tests/e2e/helpers.ts`.

## Architecture

- **Two auth layers.** Browser uses Firebase client SDK (realtime `onSnapshot`) and exchanges the ID token at `POST /api/auth/session` for an httpOnly `__session` cookie. Server code (`src/server/auth.ts`) verifies that cookie (any verified email, no domain restriction) and loads `users/{uid}` (role `sales|lead|admin`, `teamId`, `active`, `approved`). New accounts get `approved: false` until an admin approves them on `/admin` (`ADMIN_EMAILS` are pre-approved; a missing `approved` field means approved, for legacy users). `requireUser()` and `firestore.rules` reject unapproved users; the `(app)` layout redirects to `/login` without a valid session and renders only the AppShell "Chờ duyệt" screen for unapproved users.
- **Write split.** Clients may only write: per-field updates to `clients/{id}.sections.*` / `business.*` / `status`, plus `presence`, `locks`, `activity`, `meetings` subcollections. Everything authoritative — creating clients, members, assessments, quotes, comments, catalog, users — goes through Route Handlers in `src/app/api/**` using the Admin SDK. `firestore.rules` enforces this; keep rules and handlers in sync and extend `tests/rules` when changing access.
- **Brand theme**: colors live as CSS variables in `src/app/globals.css` (`--brand-orange` #FD5115, `--brand-amber` #FE9C39, `--brand-navy` #1F3153…) plus `.brand-hero`, `.brand-text`, `.brand-gradient` helpers; use theme tokens (`primary`, `secondary`…) rather than raw Tailwind palette colors.
- **5-step workspace** (`/clients/[id]?step=1..5`): one screen, all five pages stay mounted and only one is visible (`src/components/steps/*`), so never snapshot client data in `useState` at mount; keep only what the user typed. Step data is derived by pure `clientFlow()` (`src/lib/client-flow.ts`), shared with `/present`. The old tabbed page lives at `/clients/[id]/details` for old data only.
- **Runner** (`/runner`, `POST /api/runner/check`): Claude on the office PC claims the oldest queue item. Scans run as a pipeline of sub agents (`src/lib/scan-agents.ts`, `src/server/scan-agents.ts`): `discover` (find all brand channels) → one agent per platform the team's criteria need, each with its own prompt and account skill (`AGENT_SKILL`) → `summary`. The page hands out one agent at a time, `POST /api/scan-queue/[rid]/agent` validates it and returns the next; partial results live in server-only `clients/{id}/scanRuns/{rid}.parts`, progress in `scanQueue/{rid}.agents` (readable by everyone, so no client data there), and `mergeParts()` produces the same `client.scan` as before. Agents run one after another on purpose (account safety in the skills). `bi_chan` pauses the platform. The manual path on `/queue` still uses the single `buildScanPrompt()`. button names and status words must match `runnerSetupPrompt()`. Auto results stay pending (`scanPending()`) until `business.scanConfirmed` equals the request id.
- **Follow-up**: `clients/{id}.followUp` is written only by `quotes/[qid]/status`; reminders are pure logic in `src/lib/follow-up.ts`.
- **Assistant** (`/api/clients/[id]/assistant`): send Gemini only step, team, goal, case, suggested package codes, levels and Bộ chuẩn; everything typed goes through `redact()`.
- **Handbook (SOP)**: admin pastes Google Docs links on `/admin` ("Cẩm nang bán hàng cho trợ lý", `/api/admin/handbook`); the server exports Markdown via Drive (service account needs view access), `cleanHandbook()` drops images and links, `splitSections()` drops headings matching `SENSITIVE_HEADING` (chiết khấu, giá vốn…), stored in server-only `handbook/{docId}`. Each question sends only the top `searchHandbook()` hits with `[Nguồn: …]`; Bộ chuẩn wins over the handbook on prices, packages, thresholds and cases.
- **Google adapters** (`src/server/google/*`) all branch on `GOOGLE_MODE` (`mock` | `live`). Mock mode reads fixtures from `src/server/fixtures/sheets.ts` (overridable via Firestore doc `_mock/sheets`, used by e2e test 5) and writes fake Drive output to `_mock/drive/files`. Any new Google integration needs a mock path so e2e tests keep running offline.
- **Service team** (`users/{uid}.serviceTeam`: `agency` | `x`) is separate from `teamId`. Unset → AppShell shows "Bạn thuộc team nào?"; sales set it once via `POST /api/me/service-team`, later only admins change it (`/api/admin/users/[uid]`). `useCatalog()` / `loadCatalog(team)` return that team's criteria, cases and packages (`catalog/packages` vs `catalog/packagesX`); prices are one merged list.
- **Team of a client**: scoring, packages, assessment, scan checklist and `/present` use the client's team (`clientTeam()` in `src/lib/client-team.ts`: `client.serviceTeam` picked by an admin at creation, then the owner's `serviceTeam`, then `scan.team`, then the viewer's), never the viewer's own team. Use `useClientTeam(client)` / `loadClientTeam(client, user)`.
- **Scan prompt per team** (`src/lib/scan-guide.ts`): platforms are derived from the team's criteria (`platformOf`), and `GUIDE` says how Claude in the browser reads each code. When a criterion is added to the sheet, add its guide and its code to `tests/unit/scan-guide.test.ts`. `SEO-BL-RATIO` and `BUDGET-SIGN` are computed by the app, never asked; `TRIP-*` is typed by sales because Claude must not open Tripadvisor.
- **SEO metrics** (`SEO-DR/AS/TRAFFIC/BACKLINK`): Claude on the PC reads them through the official Ahrefs/Semrush connectors, never by opening those sites (`SEO_CONNECTOR`, `NO_OPEN` in `scan-guide.ts`); no connector → null and sales type them. DataForSEO is off unless `DATAFORSEO_ENABLED=true`.
- **`/flow`** (admin only, "Luồng dữ liệu"): one row per client showing sent → picked up → scanning → result → sale check → scored → quoted, with warnings, plus whether Claude on the office PC is still polling (`config/runner`, `runnerHealth()`). Steps and thresholds are pure logic in `src/lib/flow.ts`; alerts, quotes and the raw pasted block (`clients/{id}/scanRuns/{rid}`, server-only) come from `/api/admin/flow/**`.
- **Catalog cache**: admin "Đồng bộ lại" (`/api/admin/sync`) parses Sheets (`src/lib/sheets-parse.ts`) into `catalog/{prices,rules,industries,stats}` docs; the Bộ chuẩn tabs Gói/Case/Tiêu chí go to `catalog/packages`, and the optional "X - Bảng giá/Gói/Case/Tiêu chí" tabs go to `catalog/packagesX` (X prices merged into `prices`, shared codes keep the Agency price). Quotes snapshot line prices at creation; never recompute old quotes from the catalog.
- **Pure business logic lives in `src/lib`** and is shared by server and client preview: `pricing.ts` (VND rounding; server is authoritative), `stats-guard.ts` (strips any sentence whose numbers are not in the STATS library — applied to Gemini output, sales edits, and quote benefits), `packages.ts` (RULES → Cơ bản/Khuyến nghị/Toàn diện, budget warning, never auto-discount), `present.ts` (whitelist for `/present`).
- **`/present/[id]`** is a server component rendering only `toPresentation()` output; never pass raw client/assessment objects to it or its client children (e2e test 7 checks the HTML).
- **Realtime collaboration**: `src/hooks/collab.ts` (presence heartbeat, soft field locks in `clients/{id}/locks/{path with . → __}` expiring after 60 s, per-field `updateDoc` + activity log) and `src/components/editable-field.tsx`.
- **Brand matching** (`src/lib/brand-match.ts`): a Google result counts for a client only when the name matches **and** an address, phone, website or declared channel does. Name-only or conflicting hits go to `brandSignals.unsure` / `OtaHint.unsure`, are listed in `BrandCheckCard` for sales to confirm, and must never be counted in scoring.
- **Assessments** store `ai` (original) and `edited` (sales version) in `clients/{id}/assessment/current`; UI shows `edited ?? ai`.

## Gotchas

- Next 16: `params`/`cookies()` are async; `middleware` is now `proxy`; `cacheComponents` was deliberately removed from `next.config.ts` (all pages are per-user dynamic). Pages using `useSearchParams` must be under `<Suspense>`.
- Base UI components: use `buttonVariants()` on `<Link>` rather than `<Button render={<Link/>}>`.
- Admin Firestore uses `ignoreUndefinedProperties: true` (Places responses have missing fields).
- Comments query (`section` + `createdAt`) needs the composite index in `firestore.indexes.json` in production.
