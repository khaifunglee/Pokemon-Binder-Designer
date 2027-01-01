# Threat model: whole app
Date: 2026-12-24 · Commit: `7ae3127` · Status: draft, checked by a separate security audit the same day. Mitigation statuses were updated after the fixes on `fix/pre-release-review` (merged as PR #16). Updated 2027-01-01 for release prep (`chore/release-prep`, code at `75aa10a`).

## Scope & assumptions
- **In scope:** the Grail Pages mobile app (store name; the repo is PokéBinder), its on-device data, its two third-party APIs, the files it reads and writes, and its build dependencies.
- **Out of scope:** the operating system, the App Store, and the third-party APIs' own infrastructure.
- **Actors:** one user per device. There are no accounts, backend, roles, payments or credentials.
- **Data sensitivity:** low. The data is binder names, the owned-cards list and settings. A valuable collection could still interest a thief.
- **Release target:** iOS first (D11, D15). Android is deferred, but its config is covered here because the defaults are unsafe.
- An attacker with an unlocked or jailbroken device is out of scope.

## Assets
| Asset | Why it matters |
|---|---|
| Binders and collection (`pokebinder.db`) | Hours of manual work, with no server copy. **Integrity and availability matter most.** |
| Backups (`documentDirectory/backups/`) | The only recovery path after a bad restore, a failed migration or a lost phone |
| Collection contents | Reveals what the user owns, and roughly what it is worth |
| Catalogue and prices | Wrong data misleads the user; missing data blocks onboarding |
| Release build and signing identity | A poisoned dependency would run with all of the app's access |

## Entry points
- **Files:** CSV import and backup restore, both through the system document picker.
- **Network:** `api.tcgdex.net` (REST and GraphQL), `assets.tcgdex.net` (images), `api.frankfurter.dev` (rates).
- **Text fields:** binder names and search.
- **URL schemes:** a release build registers two schemes, `exp+grail-pages` and `com.khaifunglee.grailpages`, but the app has no link handling, so a link can only open the app.
- **None:** no push, WebView, background task or share-in handler is configured.

## Data flow
```mermaid
flowchart LR
  user([User])
  files[(Files / AirDrop<br/>CSV, backup JSON)]
  share[Share target<br/>chosen by the user]
  npm[npm registry]

  subgraph internet[Internet: untrusted]
    dex[TCGdex API]
    img[TCGdex image host]
    fx[frankfurter.dev]
  end

  subgraph device[App sandbox: trusted]
    ui[UI]
    parse[Parsers and validators]
    sync[Catalogue, price and rate sync]
    db[(SQLite)]
    bak[(Backup files)]
    cache[(Image and temp cache)]
  end

  subgraph build[Developer machine]
    bundle[App build]
  end

  user --> ui --> db
  files -- untrusted file --> parse --> db
  dex -- JSON --> sync --> db
  fx -- JSON --> sync
  sync -- set ids, card ids, IP --> dex
  img -- images --> cache --> ui
  db --> bak
  db -- CSV --> share
  cache -- PNG --> share
  bak -- JSON --> share
  npm -- packages --> bundle --> ui
  bundle -- project source upload --> eas[EAS Build]
  eas -- build --> asc[App Store Connect and TestFlight]
  user -- opens links --> pages[GitHub Pages<br/>privacy policy and support]
```

Release side (added 2027-01-01): the build is made on EAS from an upload of the project source, so private files must stay out of that upload (T19). The build goes to App Store Connect and TestFlight. The privacy policy and support pages are on GitHub Pages, outside the app.

## Threats
L = likelihood, I = impact, each Low / Medium / High.

| # | STRIDE | Threat & scenario | L | I | Risk | Mitigation | Status | Location |
|---|---|---|---|---|---|---|---|---|
| T1 | Denial of service | **Data lost with the phone.** Backups sit in the same sandbox as the database. Deleting the app or losing the phone removes both, unless the user exported a backup or has an OS-level device backup. | M | H | **High** | Manual export exists, and an iOS device or iCloud backup normally includes the app's files. After the first import, one prompt suggests saving a backup off the device (once). | Partial | `src/db/backupService.ts:26`, `:130`; `src/features/import/ImportScreen.tsx:159` |
| T2 | Tampering | **Poisoned npm package.** A compromised dependency ships inside the app with full access to its data. Before the fixes there was no CI, so nothing audited dependencies. (OWASP A06, A08) | L | H | **Medium** | Lockfile exists. CI on pull requests runs `npm ci`, type check, lint, tests and `npm audit --omit=dev` (high and critical fail the build). Dev dependencies are not audited: a problem there can reach the developer's machine or the CI runner, but does not ship in the app. `npm audit` finds only published advisories, so it would not catch a freshly poisoned package. Dependabot checks npm and Actions weekly, Expo SDK packages excluded. `expo-dev-client` (added for release prep) is a development-build package; its dev launcher is Debug-only. | Exists | `package-lock.json`; `.github/workflows/checks.yml`; `.github/dependabot.yml` |
| T3 | Denial of service | **One malformed set stops the set listing.** `mapSetDetail` reads `set.cardCount.official` unchecked. One set without `cardCount` throws inside `kept.map(...)`, so no set in that batch is stored. On first launch the user cannot get past onboarding until TCGdex fixes it. Existing users stop getting new sets, and the daily re-check aborts. | L | H | **Medium** | Set details are validated like cards: bad ones are skipped, logged by id and retried next sync. | Exists | `src/lib/tcgdex/setGuard.ts:27`, `src/db/ingest.ts:81` |
| T4 | Information disclosure | **Privacy wording does not match behaviour.** Opening a stats screen sends that binder's card ids and the user's IP to TCGdex. The README says no user data leaves the device, and D14 plans a "Data Not Collected" label. | H | L | **Medium** | The README now names the TCGdex and frankfurter.dev requests. The privacy policy is published on GitHub Pages and was corrected after the release-prep review. Frankfurter says it keeps no request logs. TCGdex does keep logs, at least the IP address and the requested path, which contains card ids (https://github.com/tcgdex/documentation/issues/237); the retention time is unknown. Still to do: choose the label with that in mind. | Partial | `README.md:128`, `src/features/prices/usePricedData.ts:153` |
| T5 | Tampering | **Crafted backup file** tries to inject bad rows, exhaust memory or half-replace the user's data. | L | H | **Medium** | 20 MB and 100,000-row caps, exact columns, allowlisted values, reference checks, a pre-restore backup, and one transaction. Integrity holds. An old-format file with repeated binder ids is upgraded once per binder. | Exists | `src/lib/backup/validate.ts:594`, `src/lib/backup/sparesUpgrade.ts:57` |
| T6 | Denial of service | **Failed or partial migration** after an app update damages the database. | L | H | **Medium** | Pre-update backup; migration stops if it fails. The user can choose to continue without one. | Exists | `src/db/hooks.ts:61` |
| T7 | Information disclosure | **Set symbol URLs skip the host allowlist.** Card images must come from `assets.tcgdex.net`; set symbols and logos are stored as received. A poisoned API response could make every device request an attacker's host, exposing IP addresses. | L | L | Low | Set symbol and logo URLs pass `isAllowedImageUrl`, else they are stored as null. | Exists | `src/lib/tcgdex/mappers.ts:67`, `src/features/cards/PickerSetsScreen.tsx:151`, `src/features/checklist/ChecklistSetsScreen.tsx:199` |
| T8 | Denial of service | **Rates request has no timeout or size cap,** unlike every other request. A stalled call can hang for the platform's default time; an oversized body is read whole. It does not block the UI. | L | L | Low | Rates use the same timed, capped fetch as TCGdex. | Exists | `src/db/ratesService.ts:31`, `src/lib/tcgdex/api.ts:55` |
| T9 | Information disclosure | **Page PNGs are left in temporary storage** after sharing, while CSV copies are deleted. | M | L | Low | The PNG is deleted after sharing, on success and failure. | Exists | `src/features/binders/exportPage.ts:60` |
| T10 | Information disclosure | **Android cloud backup is on by default.** Expo sets `allowBackup` to true when it is unset, so the database is eligible for Android's cloud backup. | M | L | Low | Decide on purpose: off is more private, on softens T1. | Open (Android deferred) | `app.json` |
| T11 | Elevation of privilege | **Unneeded Android permission.** Expo's template requests `SYSTEM_ALERT_WINDOW` (draw over other apps). | L | L | Low | Add it to `android.blockedPermissions`. | Planned (Android deferred) | `app.json` |
| T12 | Tampering | **Crafted CSV** tries to slow matching, exhaust memory or spoof preview text. | L | L | Low | 5 MB, 20,000-row and 500-character caps; own-key lookups; shown text cleaned. Parsing stops at the row cap, and the preview is virtualised. | Exists | `src/lib/import/limits.ts:31`, `src/lib/import/csv.ts:10`, `src/lib/import/formats.ts:192` |
| T13 | Tampering | **Formula injection in exported CSV.** A catalogue card or set name starting with `=` runs when opened in a spreadsheet. (OWASP A03) | L | M | Low | Risky fields are prefixed with an apostrophe. | Exists | `src/lib/export/csv.ts:9` |
| T14 | Tampering | **SQL injection** through search, import or restore. (OWASP A03) | L | H | Low | Drizzle builder and bound parameters. The raw export builds only `?` markers. | Exists | `src/db/rawExport.ts:13` |
| T15 | Spoofing / Tampering | **Fake or altered API responses.** | L | M | Low | HTTPS only, response size caps, checked cards, prices and rates, and card-id matching. Set details are now checked (T3, T7). Without a `content-length` header, the size cap applies only after the body is read. | Partial | `src/lib/tcgdex/graphql.ts:62`, `src/lib/tcgdex/api.ts:44` |
| T16 | Information disclosure | **Personal data in logs or alerts.** Drizzle errors contain SQL and bound values. | L | L | Low | Error class names, plus public card and set ids; users see messages written for them. | Exists | `src/lib/errorSummary.ts:10` |
| T17 | Denial of service | **Restoring repeatedly deletes manual backups.** Each restore adds a pre-restore backup and only 5 files are kept, so trying several files pushes good manual backups out. | M | M | **Medium** | The newest manual backup is never pruned. | Exists | `src/lib/backup/files.ts:39` |
| T18 | Denial of service | **Data grows past what a backup accepts.** Past about 95,000 slots, or with an over-long set name from the API, every backup fails its self-check. Restore is then blocked too. | L | M | Low | Growth stops at 80,000 slot rows on every path that adds pages; set names are capped when stored. | Exists | `src/lib/import/limits.ts:17`, `:23`, `src/db/appendPages.ts:36`, `src/lib/tcgdex/setGuard.ts:10` |
| T19 | Information disclosure | **Private working notes uploaded to EAS with a build.** The `.superpowers/` folder went into the source upload of the Simulator build, because EAS reads only the root `.gitignore`. | L | L | Low | Root `.gitignore` entry. Check `eas build:inspect --stage archive` before a build: 0 of its files now, 137 before. One earlier Simulator build (`3b9fd01b`) included them; it was deleted from the Expo project on 2027-01-01 (not confirmed that Expo's copy of the source went with it). | Exists | `.gitignore`; `6e2c5de` |

**Repudiation** does not apply: there is one local user and no shared or server-side action to dispute.

### Why the top ones matter
- **T1:** the realistic way a user loses everything is a lost phone, not an attacker.
- **T2:** dependency code runs as the app itself, so input validation cannot stop it.
- **T3:** it needs no attacker. One upstream data error could lock out every new user. Bad set answers are now skipped.
- **T4:** an inaccurate privacy label is a store-review and trust problem, even with low-sensitivity data.

## Accepted risks (proposed, for the user to confirm)
- **No encryption beyond the OS sandbox.** The data is low sensitivity, and encryption would add key-loss risk.
- **No certificate pinning.** The APIs are third-party, so a certificate change on their side would break the app.
- **Exported files are unprotected** once shared. The user chooses where they go.
- **`minimatch` advisories (3 moderate).** They are in Expo's build tooling. The only offered fix is a breaking downgrade to SDK 52.
- **Dev-only advisories (5 high on 2026-12-27, including `parse5` through `jsdom`).** They are in test tooling that does not ship in the app, and CI does not check them.

## Open questions
1. Does "Data Not Collected" hold when a third-party API receives card ids and IP addresses? The privacy policy names both services. TCGdex keeps logs (T4). Still open: whether TCGdex counts as a "third-party partner" under Apple's definition, as the app contains none of its code.
2. Should Android cloud backup be on or off (T10 against T1)?
3. Resolved: one prompt after the first import, once (D58).

## Next steps
1. Choose the App Privacy label before the App Store, given that TCGdex keeps logs (T4). The privacy policy is already published.
2. Before any Android release: decide `allowBackup` and remove `SYSTEM_ALERT_WINDOW` (T10, T11).
3. Measure the large-import and backup paths on a real device (T12, T18).
