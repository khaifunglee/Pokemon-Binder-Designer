# Grail Pages

[![Checks](https://github.com/khaifunglee/Pokemon-Binder-Designer/actions/workflows/checks.yml/badge.svg)](https://github.com/khaifunglee/Pokemon-Binder-Designer/actions/workflows/checks.yml)

An offline-first mobile app for Pokémon TCG collectors to track their collection and design digital replicas of their binders.

Built with React Native + Expo, strict TypeScript and SQLite. Everything runs on the device: no account, no backend. Status: iOS build on TestFlight (internal testing), not on the App Store yet. The repo and some docs use the working name PokéBinder.

## Why I built it

I noticed there wasn't much support for a mobile, offline-first collection tracker and binder designer, and this app aims to do both. I'm an avid collector myself, and I want to make it easier for collectors everywhere to track their collection and build their dream binder with customizable features.

## Demo

<table>
  <tr>
    <td align="center"><img src="docs/screenshots/colour-sort-demo.gif" width="250" alt="Recording of a binder being sorted by colour, with a colour group dragged to the front before applying"><br>Colour sort: pick, preview, apply</td>
    <td align="center"><img src="docs/screenshots/drag-drop.gif" width="250" alt="Recording of a card being dragged to another pocket, then held at the screen edge to turn the page"><br>Drag and drop across pages</td>
    <td align="center"><img src="docs/screenshots/template-binder.png" width="250" alt="Artist template binder with owned cards in colour and missing cards in greyscale"><br>Template binder (one artist)</td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/colour-sort.png" width="250" alt="Colour sort preview with gold cards grouped together and the group order along the top"><br>Colour preview, 3,022 cards</td>
    <td align="center"><img src="docs/screenshots/pokedex-sort.png" width="250" alt="Pokédex sort preview showing page thumbnails in Pokédex order"><br>Pokédex preview</td>
    <td align="center"><img src="docs/screenshots/move-list.png" width="250" alt="Physical re-sort checklist with three of 17 steps ticked off"><br>Move list for the real binder</td>
  </tr>
  <tr>
    <td align="center"><img src="docs/screenshots/home.png" width="250" alt="Home page listing template and collection binders"><br>Home</td>
    <td align="center"><img src="docs/screenshots/stats.png" width="250" alt="Stats page showing 42 of 95 pockets filled, the cost to complete and the missing cards by price"><br>Cost to complete</td>
    <td align="center"><img src="docs/screenshots/checklist.png" width="250" alt="Set checklist with a row for each card variant"><br>Set checklist</td>
  </tr>
</table>

## Highlights

- **Colour sort from card art:** decodes each card image on the device and files it in a colour group. [`src/lib/colour/classify.ts`](src/lib/colour/classify.ts)
- **Move list for the real binder:** turns the difference between the current and sorted layouts into steps you can follow by hand. [`src/lib/binder/diff.ts`](src/lib/binder/diff.ts)
- **Offline-first data layer:** about 21,400 cards synced into SQLite, resumable, with versioned migrations. [`src/db/catalogueSync.ts`](src/db/catalogueSync.ts)
- **Tested and checked:** 2,725 passing Jest tests, CI on every pull request, and a STRIDE threat model. [Threat model](docs/security/threat-model-whole-app.md)

## Features

**Design**

- Two binder kinds. Template binders cover a set, a Pokédex range, an artist or one Pokémon, and fill themselves from your collection: owned cards in colour, missing in greyscale. Collection binders hold the cards you place.
- Pocket layouts 2x2, 3x3, 3x4, 4x3 and 4x4, with a page-turn animation.
- Drag and drop: long-press pickup with haptics, tap-to-place fallback, and a page flip when a card is held at the screen edge. Collection binders and artist/Pokémon templates only.
- Sort by energy type, colour, rarity, Pokédex or master set: pick a sort, check the preview, tap Apply.
- Variant stacking (a card's variants share one pocket) and PNG export of a page.
- An onboarding tour plays while the card catalogue downloads on first launch.

**Track**

- Checklists per set and per variant (normal, holo, reverse holo...). A variant the catalogue is missing can be added by hand.
- Offline search by card name, set or number.
- CSV import from TCGplayer, pkmnbindr and Collectr, with a preview and a report of rows that didn't match. CSV export too.
- Stats: completion, missing cards and cost to complete from TCGplayer market prices, in your chosen currency.

**Sync with the real binder**

- Mirror capture: copy a physical binder into the app, pocket by pocket. This is manual entry, not a camera feature.
- Physical re-sort: a checklist of moves ("shift pockets 5-9 right by one", swaps, rings).
- Backups: back up and restore everything as a JSON file, with an automatic backup before a database upgrade.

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
| CI & release | GitHub Actions, Dependabot, EAS Build, TestFlight |
| Testing | Jest (jest-expo); database tests run the real migrations on node:sqlite |

## Architecture

The code is split into three layers with one-way dependencies. `src/features/` holds the screens.
They call `src/db/` services, which read and write SQLite. Those services call pure functions in
`src/lib/` that contain the sorting, diffing, layout and CSV logic, with no React or database
imports, so they are unit-tested directly. Screens read through Drizzle live queries, so any write
re-renders the UI from local data. The network is used for the first-launch catalogue download,
background re-syncs, card images, stats prices and exchange rates. After onboarding, the UI never waits on it.

```mermaid
flowchart LR
  UI["Screens<br/>src/features"] -->|service calls| DB["DB services<br/>src/db"]
  DB -->|pure function calls| LIB["Pure logic<br/>src/lib<br/>sort · colour · diff · import · backup"]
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

- Node.js 22.13 or later (checked with 22.14.0).
- iPhone/iOS is the tested platform. Android is not tested for release.
- A **development build** (EAS profile `development` in `eas.json`), or the **Expo Go** app on an iOS or Android device, on **SDK 58**. The project is pinned to SDK 58, and an Expo Go client for another SDK won't load it.

### Setup

```bash
git clone https://github.com/khaifunglee/Pokemon-Binder-Designer.git
cd Pokemon-Binder-Designer
npm ci
```

No environment variables are needed. Both external APIs are keyless.

### Run

```bash
npx expo start        # opens the development build
npx expo start --go   # opens Expo Go
```

Scan the QR code with the development build, or with Expo Go when you use `--go`. On first launch the app shows a one-time "Downloading card database…" screen while it syncs the catalogue. After that it works offline.

### Test

```bash
npm test                          # Jest tests (src/lib logic and src/db services)
npx tsc --noEmit                  # type check
npm run lint                      # ESLint (Expo config)
npx expo export --platform ios    # bundle smoke test (catches Metro resolution errors)
```

Checked on a fresh clone on 2027-01-02: 2,725 tests passed across 148 suites (1 skipped, 2 todo), no type errors, no lint errors (43 warnings). The tests cover the pure logic in `src/lib/`, and the database services run against the real migrations. Screens have no automated tests; they are checked by hand on the Simulator and a phone.

## Engineering decisions

1. **Colour groups from rules, not an average colour.** Skia decodes each card image to pixels ([`skiaDecode.ts`](src/features/colour/skiaDecode.ts)), and [`classify.ts`](src/lib/colour/classify.ts) (pure TypeScript) downsizes it to 80x112, crops the artwork, bins pixels by hue, saturation and brightness, and picks a dominant group, with special rules for dark, white, grey and pastel art. Frame-style commons, uncommons and rares use energy type instead, because they share a frame colour. Thresholds were tuned against 140 real cards, and 19 fixture images guard them in tests (2 are recorded as known misses). _Trade-off:_ some cards are still judged wrong, so users can set a card's group by hand. Readings are made in the background and cached, so a sort never waits for them.
2. **A move engine you can follow by hand.** [`diff.ts`](src/lib/binder/diff.ts) treats the re-sort as a permutation of pockets. It chains cards into pockets that become free just in time, then resolves blocking cards as rotation "rings" with one card in hand at a time. Each card is touched at most once, and runs of ±1 moves on one page collapse into "shift" instructions. Tests replay each plan on fixed-seed random layouts to prove it reaches the target.
3. **SQLite as the single source of truth.** Every read and write hits SQLite first, live queries re-render the screens, and Zustand carries only short-lived UI signals. _Trade-off:_ the expo-sqlite driver runs on the JS thread, so heavy work starts after first paint.
4. **GraphQL for the catalogue, REST for prices.** Fetching cards one at a time over REST would take about 67 minutes for the whole catalogue; one GraphQL query per set took about 40 s and 7 MB for ~21,400 cards (measured 2026-11-22, [docs/idea.md](docs/idea.md) D18). Sets download 4 at a time, and a set is marked done only after its cards are written in one transaction, so a killed app resumes. Three network failures in a row stop the run with "Connection lost" rather than failing every remaining set. _Trade-off:_ GraphQL has no prices, so prices come per card from REST, and only when stats are opened.
5. **Upgrades that don't lose data.** There are 12 migrations so far, and each needs a matching backup upgrade step; a test fails if one is missing. [`upgradeFromEveryVersion.test.ts`](src/db/__tests__/upgradeFromEveryVersion.test.ts) checks that migrating in place and restoring an old backup end with the same data, for every supported old version. If there is user data, the app tries to save a backup before it migrates, and asks before going on without one.
6. **Preview, then apply in one transaction.** A sort plan carries a fingerprint of the binder's pockets ([`fingerprint.ts`](src/lib/binder/fingerprint.ts)). Apply re-reads the pockets inside the transaction and writes nothing if they changed since the preview.

## Security

- A STRIDE threat model of the whole app is in [docs/security/threat-model-whole-app.md](docs/security/threat-model-whole-app.md).
- **No accounts, no analytics.** Binders and the collection are stored on the device, in SQLite and in JSON backup files, and the app never uploads them as such. An iOS device or iCloud backup normally includes them too.
- Some requests do reveal data. Opening a binder's stats sends its card ids to TCGdex, and browsing, viewing binders and colour sorting load card images from TCGdex, which can show which cards you hold. Exchange rates come from frankfurter.dev. Like any request, these reveal your IP address. See the [privacy policy](https://khaifunglee.github.io/grail-pages/privacy.html).
- **No secrets.** Both external APIs are keyless, and `.env` files are gitignored.
- **Untrusted input is validated before anything is written.** CSV imports go through an RFC 4180 parser and card matching that collects per-line problems rather than writing bad rows. A bad backup file is refused whole ([`validate.ts`](src/lib/backup/validate.ts)).
- Database access uses Drizzle's query builder or parameterised `sql` templates, never string-built SQL. Card search escapes LIKE wildcards in user input.
- CSV export guards against formula injection ([`csv.ts`](src/lib/export/csv.ts)). Colour reading fetches images only from the TCGdex image host over https ([`imageUrl.ts`](src/lib/tcgdex/imageUrl.ts)).
- **Supply chain.** CI fails on high or critical advisories in shipped dependencies, actions are pinned by commit SHA, and the CI token is read-only ([`checks.yml`](.github/workflows/checks.yml)).

## How it was built

Built with Claude Code as a pair programmer, inside guardrails kept in the repo: project rules in [`CLAUDE.md`](CLAUDE.md), hooks that lint each edited file and run the test suite before the agent can finish ([`.claude/settings.json`](.claude/settings.json)), numbered product decisions in [docs/idea.md](docs/idea.md), and a build log in [PROGRESS.md](PROGRESS.md). Changes go through pull requests with CI.

## What I learned

This was a big step up from my [Dishcision](https://github.com/khaifunglee/Dishcision) project. I learnt how to:

- integrate external data from REST APIs into SQLite
- set up migrations with Drizzle ORM and test them with bash scripts
- use Claude Code, with hooks that lint and test every change
- write unit tests with Jest
- set up CI with GitHub Actions and Dependabot

**Hardest problem: sorting by colour gradient.** I used Skia to decode card images, work out the primary colour in each one and classify the card into a colour group. What took the longest was tuning the parameters and testing them with examples, to make sure each card landed in the right group.

## Roadmap / known limitations

- Mirror capture and physical re-sort still need a full test on real binders.
- 60fps has not been profiled on a low-end Android device.
- The Collectr CSV format is built from its documented columns and not yet checked against a real export.
- Before an App Store release: settle how card images are used, and upgrade to Expo SDK 59.
- Later ideas: cloud sync and shareable binder links, camera card scanning.

## License

No licence is granted: all rights reserved. The code is public for portfolio review.

Card data and images come from [TCGdex](https://tcgdex.net), exchange rates from [frankfurter.dev](https://frankfurter.dev).

Pokémon and the Pokémon TCG are trademarks of Nintendo, Creatures and GAME FREAK. This is an unofficial fan project, not affiliated with or endorsed by them.
