# PokéBinder — Pokémon TCG Binder Designer (Mobile App)

## What this app is

A mobile app for Pokémon card collectors to design, visualize and organize digital
replicas of their physical binders, and track their collection. Two binder kinds:
- **Template binders** have a scope (set, Pokédex range, artist, or one Pokémon's master set)
  with a pocket per card. They fill automatically from `collection`: owned cards in colour, missing in black & white.
  Artist and Pokémon templates can also be sorted, dragged and given hand-added cards (D47).
- **Collection binders** hold only the cards you place, sorted by energy type, colour
  gradient, rarity, Pokédex, master set or custom.

Core loop: import or check off what you own → template binders fill themselves →
organize collection binders → keep the real binder in sync (mirror capture + physical
re-sort move list). Differentiators: mobile-native drag & drop, offline-first, template
binders, a real colour-gradient sort, "mirror my real binder".
Product decisions and per-feature verdicts: `docs/idea.md`. Code map: `docs/architecture.md`.
Build log: `PROGRESS.md`. The data model is `src/db/schema.ts` (the truth; not duplicated here).

## Tech stack (do not substitute without asking)

- React Native + Expo SDK 58 (managed), TypeScript strict
- Reanimated 4 + react-native-worklets + gesture-handler — ALL animations/gestures on the UI thread
- @shopify/react-native-skia — page-turn, sleeve and shuffle animations
- Zustand (app state); expo-sqlite + Drizzle ORM (local DB, single source of truth)
- TCGdex (api.tcgdex.net, free, keyless) for metadata, images and TCGplayer prices.
  - Catalogue is bulk-synced from GraphQL (`/v2/graphql`, one query per set).
  - Prices come only from REST `/v2/en/cards/{id}` (GraphQL has no pricing).
  - Exclude TCG Pocket (digital-only) sets everywhere.
- No backend, no auth, no cloud sync. Offline-capable, single-device.

## Architecture rules

- Offline-first: every read/write hits SQLite first. UI must NEVER block on network.
- Catalogue sync runs at first-launch onboarding (resumable), picks up new sets at app start,
  and a daily background re-check refreshes recent (90-day) and image-less sets.
  Images are lazy-loaded and disk-cached (expo-image).
- `cards.variants` is always `mergeVariants(...)` of TCGdex flags + REST price keys + the
  user's hand-added variants. Never infer variants.
- Prices: 24h TTL. A card with price data replaces its stored prices. A card answered without
  price data keeps its stored prices and their dates, and `price_checked_at` is still stamped, so it is
  asked again after 24h (D57). Requested only when a binder's stats screen is open (template stats, collection
  owned list; D46). Checklists make no price requests.
- Heavy work (re-sorting, diffing, import parsing, colour extraction) runs off the UI thread.
  Animations use fixed-cost proxies (~20 sprites, or the visible page's cards), never per-card.
- Keep these binder fields independent, never conflate them: `kind` + `template_scope`,
  `sort_strategy` (collection binders), `visual_theme`.
- Drag & drop: collection binders and flexible (artist, Pokémon) templates only; set and Pokédex templates have none.
- Backups: every Drizzle migration needs a matching entry in `src/lib/backup/upgrades.ts`
  (identity if it doesn't touch backed-up tables). If it changes `binders`, `pages`, `slots`,
  `collection`, `cards.manual_variants` or a backed-up setting, the entry must transform old
  backup data and get a test with a sample backup. New user data must also be added to the
  backup (`src/db/backupService.ts` export, `src/lib/backup/validate.ts`).
  `upgrades.test.ts` and `validate.test.ts` fail if an entry is missing or the validator drifts from the schema.

## UX quality bars (non-negotiable)

- Add a card to a binder in ≤ 3 steps.
- Reorganize a collection binder in 2 taps: pick a sort, see the preview, tap Apply
  (Apply writes in one transaction, refused if the binder changed, then the move animation plays).
- 60fps on animations; profile on low-end Android, not just the simulator.

## Roadmap (steps 1–8f, the SDK 58 upgrade and the pre-release review fixes merged; see `PROGRESS.md`)

Each step: plan → approval → tested commits. Step 8 specs are in `docs/superpowers/specs/2026-12-18-step8*` (8e: `2026-12-21-step8e*`).
- 8a–8d merged 2026-12-21 (PRs #9–#12): 8a fixes, 8b search/colour full-art/4x3/home page/CSV export/stats sort, 8c prices on collection binders (D46), 8d flexible templates: artist + "master set by Pokémon", sort/drag/hand-added cards (D47)
- 8e merged 2026-12-22 (PR #13): onboarding tour during the catalogue download, replay from Settings, bundled tour card images (`assets/tour-cards/`)
- 8f merged 2026-12-22 (PR #14): search fixes #42/#45 + mirror capture search fold, template move animation #43
- Expo SDK 58 upgrade merged 2026-12-23 (PR #15, merge commit `8bb8379`; checklist: `docs/superpowers/plans/2026-12-22-expo-sdk-58-checklist.md`)
- Pre-release review of the entire codebase (2026-12-24, D54), before SDK 59 and the device pass: `threat-model`, `security-auditor` and `code-reviewer` done. Fixes merged 2026-12-29 (PR #16, merge commit `048bb92`); the whole-codebase `test-writer` pass merged 2026-12-30 (PR #22, merge commit `8fd60b9`)
- Release prep (Grail Pages, D56, D60–D65): merged as PR #24 (2027-01-01); build 4 is on TestFlight with phone checks passed. Settled 2027-01-02: card art stays for the first submission (D66), privacy label "Data Not Collected" (D67) (plan: `docs/superpowers/plans/2026-12-30-release-prep.md`)
- README rewritten with screenshots (2027-01-02, commit `6949da5`); doc drift still to do
- App Store release next, on SDK 58 (D68): store listing (`docs/store/listing.md`, screenshots in `docs/store/screenshots/`), mirror capture + physical re-sort on real binders with build 4, then submission. Open: the content rights answer, release countries
- SDK 59 after the release. The 60fps pass with a synthetic import is still to do

## Out of scope (do not build, do not scaffold)

- Accounts, auth, cloud sync, any backend (Phase 2); shareable web links (PNG export only)
- AI features (Phase 2); camera card scanning (Phase 3)
- Backlog only: merged slots + custom slot images, Pokédex gaps prompt, want lists for
  collection binders, cameo card data (hand-added cameos exist since 8d), checklist rapid-tap lag fix, template owned/total on home rows

## Workflow

- **Models:** the session default is Sonnet. Use Opus (subagent or session) only for brainstorming,
  design choices and planning. Implementation subagents run on Sonnet. Doc writing (PROGRESS,
  architecture, idea, checklists) and PR write-ups go to a Haiku subagent, handed the facts as files.
  Simple steps: one Sonnet agent executes the whole plan. Complex steps: subagent-driven, Opus only
  where a task needs design judgment.
- **Reviews:** NO per-task reviews. Do one code review (plus `security-auditor` if the change touches
  input, storage or secrets) after the implementers finish a feature. Then STOP and ask the user to
  clear the conversation first, so the reviewer has no bias from the build phase. Show findings with a
  recommendation per item and wait for the user's decision before fixing.
- **PRs:** the user clears the conversation before `pr-writeup`. Never merge; the user merges after a Simulator check.
- **Handoff:** near usage limits, write `.superpowers/handoffs/pokebinder-handoff-<date>.md`.
- Conventional commits, one logical change per commit; don't commit unless asked (or the plan says so).
- Run `npx tsc --noEmit`, `npm test` and `npm run lint` before declaring a task done.

## Conventions

- No `any` without a justifying comment.
- Feature folders: `src/features/<feature>/` (components, hooks, logic co-located).
- Business logic (sorting, diffing, import parsing) is pure and unit-tested under `src/lib/`, no React imports.
- Jest for lib logic; don't chase UI test coverage.

## Commands

- `npm ci` · `npx expo start` (development build) or `npx expo start --go` (Expo Go) · `npx tsc --noEmit` · `npm test` · `npm run lint`
- `npx drizzle-kit generate` — DB migrations
- `npx expo export --platform ios` — bundle smoke test (catches Metro resolution errors)
- `npx expo install --check` — SDK version alignment check

## Gotchas

- Never `npm audit fix --force`: it jumps Expo SDK majors and breaks Metro, tsc and Jest.
  Plain `npm audit fix` is safe.
- SDK 58 is pinned on purpose (Expo Go). `react-native-worklets` must be EXACTLY the version in
  `node_modules/expo/bundledNativeModules.json` (0.13.3); re-check on any SDK change.
