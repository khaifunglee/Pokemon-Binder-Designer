# Roadmap step 3: local backup / restore (design)

Status: draft for review, 2026-11-25. Sources:
- `docs/idea.md`: verdict table ("Local backup / restore", Keep), roadmap step 3
- the brainstorming conversation of 2026-11-25 (decisions marked **user**)
- the code as of `32d8336` on `feat/step3-backup`

## Intent

A collector's binders and collection must survive three situations (**user**):
1. **Moving devices**, e.g. from the iOS Simulator to the phone.
2. **Damaged data** on a device: restore a known-good backup.
3. **Going back in time** to an earlier saved state.

Nothing leaves the device unless the user exports it. There's no backend, account or cloud
sync (CLAUDE.md scope).

## Goals

- A **Backups screen** with a dated list of backups kept inside the app (**user**).
- **Back up now** (manual) (**user**).
- **Export** any listed backup to Files / iCloud Drive / AirDrop through the share sheet (**user**).
- **Restore** from a listed backup, or from a `.json` file picked in Files (the device-move
  path; my call, needed for case 1).
- **Automatic backups** (**user**):
  - before every restore (the undo)
  - before an app update that changes the database (a pending Drizzle migration)
- **Keep the 5 newest backups in total**, manual and automatic alike; older ones are deleted
  (**user**).
- **Old backups keep restoring** after future schema changes: every database change that
  touches backed-up data ships with a backup upgrade step (**user**, enforced by a test and a
  CLAUDE.md rule).

## Non-goals

- Backing up the card catalogue (`sets`, catalogue columns of `cards`), cached prices
  (`card_prices`), exchange rates, images, or sync bookkeeping (**user**). A new device runs
  the normal one-time onboarding download; the startup/daily sync repairs missing sets and
  incomplete sets (it does not repair wrong values in existing rows, accepted).
- Merging a backup into existing data. Restore **replaces** user data (my call, agreed in the
  conversation: it fits all three cases, and the automatic pre-restore backup is the undo).
- Daily/scheduled backups, encryption, cloud upload, backups of in-memory state (an
  in-progress move list or mirror capture isn't persisted today).

## Anti-goals (a failure even if it "works")

- A restore that half-applies. Restore is all-or-nothing.
- A crafted or corrupt file that crashes the app, writes invalid rows, or runs code. The file
  is **data only**.
- A new device that skips onboarding because a backup carried sync bookkeeping.
- A failed pre-update backup that bricks app start.
- Losing the backup being restored from to the 5-backup limit.

## Constraints

- Stack is fixed: Expo SDK 54 (Expo Go), expo-sqlite + Drizzle, TypeScript strict. **No new
  dependencies**: `expo-sharing`, `expo-document-picker` and `expo-file-system` (the code uses
  `expo-file-system/legacy`, see `ImportScreen.tsx`) are already installed.
- `src/db/client.ts` opens one connection at module load, used by 29 files, so the live
  database file is never swapped. Restore rewrites rows inside it.
- Drizzle's expo-sqlite `transaction()` is **synchronous**: use a sync callback with
  `.all()` / `.run()` (see `src/db/catalogueSync.ts`).
- `PRAGMA foreign_keys = ON`: `slots.card_id` and `collection.card_id` reference `cards.id`,
  so restore only works once the catalogue exists. The Backups screen is reached from the
  binder list, which only shows after onboarding, so this holds by construction.
- Pure logic (validation, upgrades, retention, naming, summaries) goes in `src/lib/backup/`
  with Jest tests; expo-sqlite can't run under Jest.
- Untrusted input: the security-auditor runs on this step (data storage + input handling).

## Approaches considered

| | How | For | Against |
|---|---|---|---|
| **A. JSON of user rows (picked, user)** | Read each user table, write rows to a versioned `.json`. Restore: parse, validate, upgrade step by step to the current version, replace user rows in one transaction | Small file; validation and upgrades are pure `src/lib` functions tested in Jest; an outside file is only data | Each future migration that changes backed-up tables needs a matching upgrade step (a test enforces it) |
| B. Trimmed SQLite file | Copy the DB, drop catalogue tables in the copy. Restore: open it as a second DB, run the app's own migrations on it, copy tables across | No hand-written upgrades | Barely testable in Jest; a foreign SQLite file can carry triggers that run when migrations touch it; a data-wiping migration (like 0004) wipes the backup too |
| C. Whole DB file (original roadmap one-liner) | Share / replace `pokebinder.db` | Simplest export | Ruled out by excluding the catalogue (~8 MB); replacing the open DB needs an app restart Expo Go can't do cleanly |

## What a backup contains

Exactly the user's data (**user**, list agreed in the conversation):

| Source | Rows | Notes |
|---|---|---|
| `binders` | all | all columns |
| `pages` | all | all columns |
| `slots` | all | card, variant, quantity, condition |
| `collection` | all | what the user owns |
| `cards.manual_variants` | `(card_id, manual_variants)` where non-empty | lives on catalogue rows, so it's exported as its own list and re-applied on restore |
| `app_settings` | allowlisted user keys only: `displayCurrency` today | **never** `catalogueOnboardedAt` / `catalogueRecheckedAt` |

### File format (my call)

```jsonc
{
  "format": "pokebinder-backup",   // magic string, checked first
  "schemaVersion": 6,              // number of applied Drizzle migrations (0000–0005 = 6)
  "createdAt": "2026-11-25T14:03:05.000Z",
  "reason": "manual",              // "manual" | "pre-restore" | "pre-update"
  "appVersion": "1.0.0",           // informational only
  "summary": { "binders": 3, "cards": 412 },   // for the list; recomputed on restore, never trusted
  "sets": [ { "id": "me04", "name": "…" } ],   // every set a backed-up card belongs to, for messages only
  "data": {
    "binders":       [ { "id": "…", "name": "…", "layout": "3x3", … } ],
    "pages":         [ … ],
    "slots":         [ … ],
    "collection":    [ … ],
    "manualVariants":[ { "card_id": "…", "manual_variants": ["…"] } ],
    "settings":      { "displayCurrency": "AUD" }
  }
}
```

- Rows are stored **as SQLite returns them for raw `SELECT *`** (snake_case column names,
  timestamps as integers, JSON columns as their stored text). That makes the exporter
  schema-agnostic, which the pre-update backup needs (it reads a database that is one or more
  migrations behind the code).
- `schemaVersion` is derived from `__drizzle_migrations`: the number of journal entries
  (`drizzle/meta/_journal.json`) whose `when` ≤ the latest applied `created_at`. Drizzle
  itself decides "pending" by comparing `created_at` to each entry's `when`
  (`node_modules/drizzle-orm/sqlite-core/dialect.js`), so this matches it exactly.
- `summary.cards` = **distinct cards owned** (distinct `card_id` in `collection`, all
  variants and copies counted once); `summary.binders` = binder count (my call). Shown as
  "3 binders · 412 cards owned".
- `sets` lists `(id, name)` for every set that a `collection`, `slots` or `manualVariants`
  card belongs to, taken from the exporting device's `sets` table. Restore uses it **only to
  name sets** in the missing-cards message (it never writes `sets` rows), so the message
  doesn't have to guess a set from a card id prefix (my call; it's in the format from v6 so
  no upgrade step is needed). Validated like the rest: bounded strings, unknown sets ignored.
- **Oldest supported version: 6** (after 0005). Migration 0004 wiped all user data, so no
  meaningful earlier backup can exist. Files below 6 are refused with a clear message.

### Upgrade chain (the "always upgrade backups" rule, user)

- `src/lib/backup/upgrades.ts` holds one entry per migration from version 6 on:
  `upgrades[v]` turns version-`v` data into version-`v+1` data. A migration that doesn't touch
  backed-up tables gets an explicit identity entry, so nothing is implicit.
  - Example for step 5: add `kind: 'collection'` and `template_scope: null` to every binder.
- **Enforcing test:** the number of journal entries must equal `6 + Object.keys(upgrades).length`
  for versions ≥ 6, so adding a migration without an upgrade entry fails `npm test`.
- **CLAUDE.md rule** (added in this step, under Architecture rules): "Every Drizzle migration
  needs a matching entry in `src/lib/backup/upgrades.ts` (identity if it doesn't touch
  backed-up tables) and, if it changes backed-up tables, an upgrade test with a sample backup.
  Also update the backed-up columns/keys list if new user data is added."
  `docs/architecture.md` gets the same note.
- A backup with `schemaVersion` **greater** than the app's is refused: "This backup is from a
  newer version of the app. Update the app, then restore."

## Validation (untrusted input)

Runs in `src/lib/backup/validate.ts` after upgrading to the current version, before any write.
Fails closed with one user-readable reason, and collects no partial results.

- **Size cap** before parsing (my call: 20 MB; a large real collection is well under 1 MB).
- `JSON.parse` in try/catch; then `format`, `schemaVersion` (integer), `data` shape.
- Per table: required columns present with the right primitive types; unknown columns
  rejected; strings length-bounded; enums checked (`layout` = `BINDER_LAYOUTS`, `sort_strategy` =
  `SORT_STRATEGIES`, manual variants ⊆ `KNOWN_VARIANTS` from `src/lib/tcgdex/mappers.ts`;
  slot/collection variants are bounded identifier strings, since price keys can add others); `quantity` / `quantity_owned` positive integers within a sane bound.
- Referential integrity inside the file: every page's binder exists, every slot's page exists,
  `(binder_id, page_index)` and `(page_id, slot_index)` unique, `slot_index` within the
  binder layout's capacity, primary keys unique.
- `visual_theme` (JSON text or null): parsed and checked against the `VisualTheme` type's
  known keys only; anything else is rejected (my call).
- `settings` keys outside the allowlist are ignored (not an error), so an older app's backup
  stays restorable if a setting is later removed.
- Hand-written validators, in the style of `src/lib/import/` (my call, so as not to add a
  schema library; a library like zod would be a new dependency to approve).
- All writes use Drizzle's query builder (parameterised); nothing from the file is ever
  concatenated into SQL.

## Restore

1. Pick a backup (list) or a file (document picker, `copyToCacheDirectory: true`).
2. Read → parse → upgrade → validate. On failure: alert with the reason; nothing changed.
3. Confirm: "Replace your current binders and collection with this backup? (3 binders, 412
   cards, from 25 Nov 2026, 14:03). A backup of your current data is saved first."
4. **Automatic `pre-restore` backup** of the current data, **only if there is user data**
   (any binder or collection row), the same rule as the pre-update backup, so an empty file
   never pushes a real backup out of the 5 (my call). If it fails, stop (nothing changed).
5. **One synchronous transaction:**
   - delete `slots`, `pages`, `binders`, `collection`; clear `cards.manual_variants` to `[]`
   - insert the backup's binders, pages, slots, collection
   - set `manual_variants` on the listed cards
   - recompute `cards.variants` for every card whose manual or in-use variants changed, with
     `mergeVariants` + `loadVariantSources` (same rule as `src/db/catalogueSync.ts`; never infer)
   - upsert allowlisted settings
6. **Cards not in this device's catalogue** (e.g. a set that failed to sync, or a card TCGdex
   removed) (my call): those `collection` rows and manual variants are skipped and those
   pockets restore as empty pockets. The result says how many and names the sets from the
   backup's `sets` list, e.g. "12 cards from Ascended Heroes and Delta Reign aren't on this
   device yet; restore again after the catalogue syncs." The source
   backup is unchanged, so restoring it again later recovers them.
7. Afterwards: reset `src/state/` UI stores (selection/drag state may name deleted binders) and
   pop navigation to the binder list. Live queries re-render from the new rows.
8. Prune to 5, never deleting the backup restored from (**user** limit; safeguard is my call).

A file picked from Files is restored directly and **not** added to the in-app list (my call:
it already exists outside the app; the pre-restore backup covers undo).

## Automatic pre-update backup

Replace `useMigrations` in `src/db/hooks.ts` with an explicit startup sequence:
1. Read the applied version (no `__drizzle_migrations` table = fresh install → skip to 3).
2. If migrations are pending **and** there is user data (any binder or collection row): export
   a `pre-update` backup with the schema-agnostic exporter at the **old** version.
3. Run Drizzle's `migrate(db, migrations)`, then continue as today (onboarding / startup sync).
4. Prune to 5.

If step 2 fails (my call): show an error screen with **Retry** and **Continue without
backup**. Data safety is the point of the feature, but the app must not be blocked forever.

## Storage, naming and retention

- Directory: `FileSystem.documentDirectory + 'backups/'`.
- Filename (my call): `pokebinder-backup-<ISO time with ':' → '-'>-<reason>.json`, so the list
  sorts and labels from filenames; the summary is read from each file (≤ 5 small files).
- Retention: a pure function picks which files to delete: newest 5 kept, plus the protected
  file during a restore.
- The screen notes in one line: "Backups in this list are deleted with the app (or with Expo
  Go). Export to Files to keep a copy."

## Backups screen (my call)

Reached from a new **Backups** link in the binder list header, next to Checklists.

```
Backups                                  
───────────────────────────────────────── 
[ Back up now ]   [ Restore from file… ]  
Backups here are deleted with the app.    
Export to Files to keep a copy.           
───────────────────────────────────────── 
25 Nov 2026, 14:03 · Manual               
3 binders · 412 cards owned     ⋯        
24 Nov 2026, 09:12 · Before restore       
3 binders · 398 cards owned     ⋯        
20 Nov 2026, 18:40 · Before app update    
2 binders · 210 cards owned     ⋯        
```

`⋯` opens: Restore… / Export… / Delete. Export uses
`Sharing.shareAsync(uri, { mimeType: 'application/json', UTI: 'public.json' })`.

## Testing

- **Jest (`src/lib/backup/`):** format round-trip; upgrade chain incl. the journal-count
  enforcement test; validation rejects (bad magic, newer version, version < 6, wrong types,
  unknown columns, dangling page/slot references, duplicate indexes, slot index beyond layout,
  oversized input, non-JSON); allowlist drops sync keys; retention (5 kept, protected file
  kept); filename build/parse; summary; missing-card partitioning (which rows to skip).
- **Simulator check (user):** back up, change data, restore, see the undo backup; export to
  Files; restore from a file; refused newer-version file; corrupt file; a fake pending
  migration produces a pre-update backup (builder decides how to simulate safely);
  Simulator → phone move via AirDrop/Files (also counts toward the step 8 phone pass).
- `npx tsc --noEmit`, lint, `npm test`, `npx expo export --platform ios`; security-auditor on
  the diff.

## Left to the builder

- Module split between `src/lib/backup/` (pure) and `src/db/backupService.ts` (I/O), and the
  task order.
- Exact string-length and quantity bounds.
- How to simulate a pending migration in the Simulator check without shipping a fake one.
- Wording of alerts and the result message, within the meanings above.
