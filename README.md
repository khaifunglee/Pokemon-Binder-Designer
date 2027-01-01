# PokéBinder

An offline-first mobile app for Pokémon TCG collectors to design digital replicas of their
physical card binders, organize them in one tap, and get a step-by-step move list for
re-sorting the real binder to match.

Built with React Native + Expo, TypeScript (strict), SQLite + Drizzle, Reanimated 4 and Skia.
It covers the full app on one device: a relational schema with versioned migrations, a resumable
sync from GraphQL and REST APIs, unit-tested business logic, and gesture-driven UI animated on the
UI thread.

## Demo

<!-- TODO: add screenshots or a screen recording (binder spread, drag & drop, auto-organize, move list) -->
_Screenshots coming soon._

## Features

- **Binders with real pocket layouts**: 2x2, 3x3, 3x4 or 4x4, with page navigation and a page-turn animation.
- **Drag & drop cards between pockets**: long-press pickup with haptics, tap-to-place fallback, and auto page-flip when you hold a card at the screen edge.
- **Offline card catalogue**: on first launch the app downloads card data for every set from [TCGdex](https://tcgdex.dev) into SQLite, with progress, resume after a kill, and Retry / Continue when offline or a set fails. New and recently released sets re-sync in the background at startup. Digital-only TCG Pocket sets are excluded.
- **Add cards by search or set browser**: searches run against the local catalogue. Images load lazily into a disk cache, and a card with no image shows its name and number instead.
- **One-tap auto-organize** by master set, colour, Pokédex number, rarity or custom order. A shuffle animation plays while it computes.
- **Physical re-sort move list**: diffs your current binder against the sorted target and outputs instructions you can follow at a real binder ("shift pockets 5–9 right by one", swaps, rings), with checkable steps.
- **Mirror capture**: walk your physical binder pocket by pocket (with skip-slot) to recreate it in the app.
- **Set checklists** with rapid multi-tap toggles for tracking what you own, per variant (normal, holo, reverse holo…). Long-press a row to add a variant the data source is missing.
- **CSV import** from TCGplayer, pkmnbindr and Collectr exports, with a preview and per-line problem report.
- **Collection stats**: completion %, missing-card list, and cost-to-complete from TCGplayer market prices, shown in your chosen currency.
- **Variant stacking** and **PNG export** of a binder page.

Everything runs on-device: no account, no backend, works offline after card data is cached.

## Tech stack

| Layer | Tech |
|---|---|
| App | React Native 0.88, Expo SDK 58 (managed), React 19, TypeScript strict |
| Navigation | React Navigation 7 (native stack) |
| Animation & gestures | Reanimated 4 + react-native-worklets, Gesture Handler, `@shopify/react-native-skia` |
| Data | `expo-sqlite` + Drizzle ORM (migrations via drizzle-kit) |
| State | Zustand (transient UI signals only; SQLite is the source of truth) |
| External data | TCGdex API (cards, images, TCGplayer prices), frankfurter.dev (ECB exchange rates), both keyless |
| Device APIs | expo-image (disk cache), expo-haptics, expo-document-picker, expo-sharing, react-native-view-shot |
| Testing | Jest via `jest-expo` |

## Architecture

The code is split into three layers with one-way dependencies. `src/features/` holds the screens.
They call `src/db/` services, which read and write SQLite. Those services call pure functions in
`src/lib/` that contain the sorting, diffing, layout and CSV logic, with no React or database
imports, so they are unit-tested directly. Screens read through Drizzle live queries, so any
write re-renders the UI from local data. The network is used for the one-time catalogue download,
background re-syncs and stats prices. The UI never waits on it after onboarding.

```mermaid
flowchart LR
  UI["Screens<br/>src/features"] -->|service calls| DB["DB services<br/>src/db"]
  DB -->|pure function calls| LIB["Pure logic<br/>src/lib<br/>sort · organize · diff · import"]
  DB -->|SQL via Drizzle| SQLITE[("SQLite<br/>on device")]
  SQLITE -->|live query updates| UI
  DB -->|GraphQL: catalogue sync<br/>REST: sets, prices| TCGDEX["TCGdex API"]
  DB -->|HTTPS, 24h cache| FX["frankfurter.dev"]
  UI -->|image URIs| IMG["expo-image<br/>disk cache"]
```

More detail: [docs/architecture.md](docs/architecture.md) (code map and data flow) and
[docs/idea.md](docs/idea.md) (roadmap and decisions).

## Getting started

### Prerequisites

- Node.js 22 (verified with 22.14.0) and npm 10
- A **development build** (EAS profile `development` in `eas.json`), or the **Expo Go** app on an iOS or Android device, on **SDK 58**. The project is pinned to SDK 58, and an Expo Go client for another SDK won't load it.

### Setup

```bash
git clone <this-repo-url>
cd "Pokemon Binder Designer"
npm ci
```

No environment variables are needed. Both external APIs are keyless (see [.env.example](.env.example)).

### Run

```bash
npx expo start        # opens the development build
npx expo start --go   # opens Expo Go
```

Scan the QR code with the development build, or with Expo Go when you use `--go`. On first launch the app shows a one-time "Downloading card
database…" screen while it syncs the catalogue. After that it works offline.

### Test

```bash
npm test                          # Jest unit tests (pure logic in src/lib)
npx tsc --noEmit                  # type check
npm run lint                      # ESLint (Expo config)
npx expo export --platform ios    # bundle smoke test (catches Metro resolution errors)
```

2,520 Jest tests across 136 suites (run 2026-12-24) cover the core logic: sorting, auto-organize, the
re-sort diff engine and its phrasing, layout, drag & drop, stacking, completion stats, CSV parsing /
format detection / card matching, search, currency, and the TCGdex layer (REST and GraphQL mapping,
TCG Pocket filtering, sync planning, variant merging).

## Engineering decisions

- **SQLite as the single source of truth, with live queries instead of a client-side store.**
  Every read and write hits local SQLite first, and Drizzle `useLiveQuery` re-renders screens on change. Zustand only carries short-lived UI signals. _Trade-off:_ the expo-sqlite driver runs on the JS thread, so heavy jobs like auto-organize start the shuffle animation first and yield ~80ms before computing, letting the animation act as the loading state.
- **Business logic as pure functions, separate from the database.**
  Sorting, organize planning, the move diff and CSV parsing live in `src/lib/` with no React or DB imports. This makes the hardest logic quick to unit-test and means the DB layer is mostly thin orchestration. _Trade-off:_ screens have no automated tests.
- **A move engine you can follow by hand.**
  [`src/lib/binder/diff.ts`](src/lib/binder/diff.ts) treats the re-sort as a permutation of pockets. It first chains cards into pockets that become free just in time, then resolves cards that block each other as rotation "rings" (one card in hand at a time). Every card is touched at most once, and runs of ±1 moves on the same page are collapsed into "shift" instructions. The tests replay each plan with a step simulator to prove it reaches the target. The physical target is built by the same planner as digital auto-organize, so committing the move list gives the same layout.
- **Fixed-cost animations.**
  The shuffle and page-turn overlays draw a fixed set of Skia sprites (~16 for the shuffle) instead of animating every card, so cost doesn't grow with binder size. The drag edge-flip check runs in a `useFrameCallback` worklet each frame, because checking only on finger movement made the flip up to a second late when the finger was still.
- **Bulk catalogue sync over GraphQL, prices over REST.**
  Fetching cards one at a time over REST would take about 67 minutes for the whole catalogue; one GraphQL query per set took about 40 s and 7 MB for ~21,400 cards (measured 2026-11-22, [docs/idea.md](docs/idea.md) D18). Sets download 4 at a time, a set is marked done only after its cards are written in one transaction (so a killed app resumes), and three network failures in a row stop the run with "Connection lost" instead of failing every remaining set. _Trade-off:_ GraphQL has no prices, so prices still come per card from REST, and only when stats are opened.
- **Variants merged from sources, never guessed.**
  TCGdex's variant flags are placeholders ("normal only") for some whole sets, so [`mergeVariants`](src/lib/tcgdex/variants.ts) combines the flags, the TCGplayer price keys, variants the user added by hand, and variants already owned or placed. Real price data beats a placeholder flag, but nothing is inferred, and a variant the user owns is never dropped by a re-sync.
- **Ownership stored apart from placement.**
  The `collection` table (one row per owned card + variant, with a spares flag) records what you own, independently of which pockets a card sits in. Checklists, import and stats stay correct even when a card isn't in any binder. Prices are stored in USD and converted only at display time.

## Security

- **No accounts, no analytics, no developer server.** Binders and the collection are stored on the device, in SQLite and in JSON backup files, and the app never uploads them as such. An iOS device or iCloud backup normally includes both. Some requests do reveal data: opening a binder's stats sends its card ids to TCGdex, and browsing, viewing your binders and colour sorting load card images from TCGdex, which can show which cards you hold. Exchange rates come from frankfurter.dev. Like any request, these reveal your IP address. See the [threat model](docs/security/threat-model-whole-app.md).
- **No secrets.** Both external APIs are keyless, and the app reads no environment variables. `.env` files are gitignored. [.env.example](.env.example) notes that `EXPO_PUBLIC_` variables are bundled in plain text, so they must never hold secrets.
- **Untrusted input is parsed defensively.** CSV imports go through an RFC 4180 parser, format detection by header, and card matching that collects per-line problems for review instead of failing or writing bad rows. Database access goes through Drizzle's query builder and parameterised `sql` templates, never string-built SQL. Card search escapes LIKE wildcards in user input.

## What I learned / challenges

<!-- TODO: in your own words. Why you built it (passion project), what you learned, the hardest problem you solved. -->

## Roadmap / known limitations

- **Phone checks:** SDK 58 checks C1–C12 passed on an iPhone SE Simulator and on a phone (Expo Go). Mirror capture and the physical re-sort on real binders are still to do (device pass, after SDK 59).
- **60fps profiling pass not done yet.** It needs a real, ideally low-end, Android device.
- The Collectr CSV format is based on a reconstructed sample and needs a real export to confirm. The pkmnbindr format was checked against a real export (received 2026-12-08).
- Release prep is next: store name Grail Pages, bundle ID `com.khaifunglee.grailpages`, app icon and splash screen, privacy policy, EAS build. The upgrade to Expo SDK 59 is planned for January.
- Planned later: cloud sync and shareable binder links (Phase 2), camera card scanning (Phase 3).

## License

No licence is granted: all rights reserved. The code is public for portfolio review.

Pokémon and the Pokémon TCG are trademarks of Nintendo, Creatures and GAME FREAK. This is an
unofficial fan project, not affiliated with or endorsed by them.
