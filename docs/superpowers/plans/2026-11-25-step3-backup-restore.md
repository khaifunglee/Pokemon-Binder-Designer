# Step 3: Local Backup / Restore Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Back up the user's own data (binders, pages, pockets, collection, manual variants, display currency) to versioned JSON files kept in an in-app list, exportable through the share sheet, and restore them all-or-nothing, with automatic backups before a restore and before a database update.

**Architecture:** Pure, Jest-tested logic in `src/lib/backup/` (format, version maths, upgrade chain, validation, missing-card partitioning, file naming and retention). One I/O module, `src/db/backupService.ts`, reads raw rows schema-agnostically, writes files with `expo-file-system/legacy`, and restores in one synchronous Drizzle transaction. `src/db/hooks.ts` takes over from `useMigrations` so it can back up before migrating. A new Backups screen drives it.

**Tech Stack:** Expo SDK 54, TypeScript strict, expo-sqlite + Drizzle, `expo-file-system/legacy`, `expo-sharing`, `expo-document-picker`, Zustand, Jest (`jest-expo`).

**Spec:** `docs/superpowers/specs/2026-11-25-step3-backup-restore-design.md`

## Global Constraints

- No new dependencies. Use `expo-file-system/legacy` (as `src/features/import/ImportScreen.tsx` does), `expo-sharing`, `expo-document-picker`.
- `src/lib/` has no React or runtime DB imports; type-only imports from `src/db/schema` and constant imports (`BINDER_LAYOUTS`, `SORT_STRATEGIES`) are allowed (precedent: `src/lib/binder/layout.ts`).
- Drizzle's expo-sqlite `transaction()` is synchronous: a sync callback using `.all()` / `.run()` only.
- All writes through Drizzle's query builder; nothing from a backup file is concatenated into SQL.
- Backed-up settings allowlist: `['displayCurrency']`. Never back up or restore `catalogueOnboardedAt` / `catalogueRecheckedAt`.
- Retention: 5 newest backup files in total, any reason; the file being restored from is never deleted.
- Size cap: 20 MB (`20 * 1024 * 1024` bytes) before parsing.
- Backups directory: `FileSystem.documentDirectory + 'backups/'`.
- Magic string: `"pokebinder-backup"`.
- Oldest supported backup version: **6** (as the spec says). Lower versions are refused; the pre-update backup is skipped on a database below 6 (no device has user data at version 5: the Simulator is at 6, the phone predates 0004, which wipes user data).
- Run before every commit: `npx tsc --noEmit`, `npm test`, `npm run lint` (0 errors).

## Review Focus

1. **A backup whose binder layout no longer fits its slots** (e.g. a hand-edited file with `slot_index` 12 in a `3x3` binder): reject with "This backup is damaged", nothing written. Test in Task 3.
2. **Restore over a device whose catalogue is missing some cards**: pockets come back empty, owned rows for those cards are skipped, the message names the sets; nothing throws a foreign-key error. Tests in Task 4; manual check in Task 8.
3. **A file that isn't JSON or isn't ours** (a CSV, a PNG, `{}`, `[]`, `null`): one readable reason, no crash. Test in Task 3.
4. **Junk files in the backups directory** (a name that doesn't parse, an unreadable file): never deleted by retention, listed with no summary rather than crashing the screen. Test in Task 5; list handling in Task 6.
5. **Restoring the oldest of 5 backups**: the automatic pre-restore backup makes 6 files; retention must delete a different one. Test in Task 5.

---

## File Structure

| File | Responsibility |
|---|---|
| `src/lib/backup/format.ts` | Types, constants, `schemaVersionFor`, `CURRENT_SCHEMA_VERSION` |
| `src/lib/backup/upgrades.ts` | `UPGRADES` registry and `upgradeData` |
| `src/lib/backup/validate.ts` | `parseBackup`: text → validated, upgraded `RestoreData` or a reason |
| `src/lib/backup/build.ts` | `buildBackup` (raw rows → `BackupFile`), `summarize` |
| `src/lib/backup/missing.ts` | `partitionForCatalogue`, `missingCardsMessage` |
| `src/lib/backup/files.ts` | `backupFileName`, `parseBackupFileName`, `selectForDeletion` |
| `src/lib/backup/__tests__/*.test.ts` | One test file per module above |
| `src/db/backupService.ts` | Raw export, file I/O, share, list, prune, restore transaction |
| `src/db/hooks.ts` | Startup: version check → pre-update backup → `migrate` → existing onboarding flow |
| `App.tsx` | Pre-update backup error screen; `Backups` route |
| `src/features/backup/BackupsScreen.tsx` | The Backups screen |
| `src/navigation/types.ts`, `src/features/binders/BinderListScreen.tsx` | Route + header link |
| `src/state/uiStore.ts` | `reset()` action used after restore |
| `CLAUDE.md`, `docs/architecture.md`, `PROGRESS.md` | The "every migration needs a backup upgrade" rule; code map; build log |

---

### Task 1: Backup format and schema version maths

**Files:**
- Create: `src/lib/backup/format.ts`
- Test: `src/lib/backup/__tests__/format.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export const BACKUP_FORMAT = 'pokebinder-backup';
  export const MIN_SCHEMA_VERSION = 6;
  export const CURRENT_SCHEMA_VERSION: number; // journal.entries.length (6 today)
  export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;
  export const KEEP_BACKUPS = 5;
  export const USER_SETTING_KEYS = ['displayCurrency'] as const;
  export type BackupReason = 'manual' | 'pre-restore' | 'pre-update';
  /** A row exactly as raw `SELECT *` returns it (snake_case keys). */
  export type RawRow = Record<string, string | number | null>;
  export interface BackupSet { id: string; name: string; cardIds: string[] }
  export interface BackupData {
    binders: RawRow[]; pages: RawRow[]; slots: RawRow[]; collection: RawRow[];
    manualVariants: { card_id: string; manual_variants: string[] }[];
    settings: Record<string, string>;
  }
  export interface BackupFile {
    format: typeof BACKUP_FORMAT; schemaVersion: number; createdAt: string;
    reason: BackupReason; appVersion: string;
    summary: { binders: number; cards: number };
    sets: BackupSet[];   // spec's (id, name) list, plus the card ids so missing cards can be named
    data: BackupData;
  }
  /** Version = number of journal entries applied (drizzle compares created_at to `when`). */
  export function schemaVersionFor(journalWhens: number[], lastAppliedCreatedAt: number | null): number | null;
  ```
- `CURRENT_SCHEMA_VERSION` imports `../../../drizzle/meta/_journal.json` (`resolveJsonModule` is on via `expo/tsconfig.base`).

- [ ] **Step 1: Write the failing tests**

```ts
const whens = [100, 200, 300, 400, 500, 600];
it('fresh install has no version', () => expect(schemaVersionFor(whens, null)).toBeNull());
it('counts applied entries', () => {
  expect(schemaVersionFor(whens, 500)).toBe(5);
  expect(schemaVersionFor(whens, 600)).toBe(6);
});
it('a created_at beyond the journal (newer app ran here) counts every entry', () =>
  expect(schemaVersionFor(whens, 999)).toBe(6));
it('current version is the journal length', () => expect(CURRENT_SCHEMA_VERSION).toBe(6));
```

- [ ] **Step 2: Run** `npx jest src/lib/backup/__tests__/format.test.ts` — expect FAIL (module not found).
- [ ] **Step 3: Implement `format.ts`** with the interfaces above.
- [ ] **Step 4: Run** the same command — expect PASS.
- [ ] **Step 5: Commit** `feat: backup file format and schema version helper`

---

### Task 2: Upgrade chain, its enforcing test, and the CLAUDE.md rule

**Files:**
- Create: `src/lib/backup/upgrades.ts`
- Test: `src/lib/backup/__tests__/upgrades.test.ts`
- Modify: `CLAUDE.md` (Architecture rules), `docs/architecture.md` (code map + rule)

**Interfaces:**
- Consumes: `BackupData`, `MIN_SCHEMA_VERSION`, `CURRENT_SCHEMA_VERSION` (Task 1).
- Produces:
  ```ts
  export type Upgrade = (data: BackupData) => BackupData;
  /** Key = from-version; UPGRADES[v] turns version-v data into version v+1. */
  export const UPGRADES: Readonly<Record<number, Upgrade>>;
  export function upgradeData(data: BackupData, fromVersion: number, toVersion?: number): BackupData;
  ```
- `UPGRADES` starts empty (`{}`): MIN and CURRENT are both 6 today. Step 5's migration will add `UPGRADES[6]` (binders get `kind: 'collection'`, `template_scope: null`).

- [ ] **Step 1: Write the failing tests**

```ts
it('has exactly one entry per migration from MIN to CURRENT', () => {
  const expected = Array.from(
    { length: CURRENT_SCHEMA_VERSION - MIN_SCHEMA_VERSION },
    (_, i) => String(MIN_SCHEMA_VERSION + i),
  );
  // Failing here means a migration was added without a backup upgrade step:
  // add UPGRADES[n] (identity if it doesn't touch backed-up tables). See CLAUDE.md.
  expect(Object.keys(UPGRADES).sort()).toEqual(expected);
});
it('current-version data is returned unchanged', () => { /* upgradeData(data, 6) toEqual data */ });
it('throws when a step is missing', () =>
  expect(() => upgradeData(data, CURRENT_SCHEMA_VERSION, CURRENT_SCHEMA_VERSION + 1)).toThrow());
```

- [ ] **Step 2: Run** `npx jest src/lib/backup/__tests__/upgrades.test.ts` — expect FAIL.
- [ ] **Step 3: Implement `upgrades.ts`.** `upgradeData` applies `UPGRADES[v]` for `v = fromVersion … toVersion-1` (default `toVersion = CURRENT_SCHEMA_VERSION`) and throws if an entry is missing.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Add the rule.** In `CLAUDE.md` → Architecture rules, add:
  > - Backups: every Drizzle migration needs a matching entry in `src/lib/backup/upgrades.ts` (identity if it doesn't touch backed-up tables). If it changes `binders`, `pages`, `slots`, `collection`, `cards.manual_variants` or a backed-up setting, the entry must transform old backup data and get a test with a sample backup. New user data must also be added to the backup (`src/db/backupService.ts` export, `src/lib/backup/validate.ts`). `upgrades.test.ts` fails if an entry is missing.

  Add the same rule plus the `src/lib/backup/` and `src/db/backupService.ts` entries to `docs/architecture.md`'s code map.
- [ ] **Step 6: Commit** `feat: backup upgrade chain with per-migration enforcement`

---

### Task 3: Parse and validate a backup file

**Files:**
- Create: `src/lib/backup/validate.ts`
- Test: `src/lib/backup/__tests__/validate.test.ts` (fixtures built in-test via a `validBackup()` helper)

**Interfaces:**
- Consumes: Task 1 types/constants, `upgradeData` (Task 2), `BINDER_LAYOUTS`, `SORT_STRATEGIES` from `src/db/schema`, `layoutSpec` from `src/lib/binder/layout`, `KNOWN_VARIANTS` from `src/lib/tcgdex/mappers`, `VisualTheme`.
- Produces:
  ```ts
  export interface RestoreData {
    binders: (typeof binders.$inferInsert)[];   // camelCase, Dates, booleans, parsed visualTheme
    pages: (typeof pages.$inferInsert)[];
    slots: (typeof slots.$inferInsert)[];
    collection: (typeof collection.$inferInsert)[];
    manualVariants: { cardId: string; variants: string[] }[];
    settings: { key: string; value: string }[];   // allowlisted keys only
    sets: BackupSet[];
  }
  export type ParseResult =
    | { ok: true; backup: BackupFile; restore: RestoreData }
    | { ok: false; reason: string };
  export function parseBackup(text: string): ParseResult;
  ```
- Order: size (`text.length > MAX_BACKUP_BYTES`) → `JSON.parse` → `format` → `schemaVersion` integer and in range → `upgradeData` → per-row validation and mapping → referential checks. First failure wins.
- Exact reasons (copy fixed by the spec / this plan):
  - not ours or not JSON: `"This file isn't a PokéBinder backup."`
  - newer: `"This backup is from a newer version of the app. Update the app, then restore."`
  - older than MIN: `"This backup is from an older version of the app and can't be restored."`
  - too large: `"This file is too large to be a PokéBinder backup."`
  - anything else: `"This backup is damaged: <short detail>."` (detail names table + field, e.g. `slots: slot_index out of range`; never echoes file content).
- Row rules: required columns present with the right primitive type; unknown columns rejected; ids and strings ≤ 200 chars; `name` ≤ 200; variants match `/^[A-Za-z0-9]{1,40}$/`, manual variants ⊆ `KNOWN_VARIANTS`; `quantity` and `quantity_owned` integers 1–9999; `variant_stacking` 0/1; timestamps non-negative integers; `visual_theme` null or JSON text of an object with only `coverImageUri` / `accentColor` strings (≤ 2000 chars); `card_id` in slots may be null, and then `variant` and `condition` must be null too (an empty pocket); `condition` is null or a string ≤ 40.
- Referential rules: unique ids per table; unique `(binder_id, page_index)` and `(page_id, slot_index)`; every page's binder and every slot's page exists; `0 ≤ slot_index < layoutSpec(layout).slotsPerPage`; unique `(card_id, variant)` in collection; settings outside `USER_SETTING_KEYS` silently dropped.

- [ ] **Step 1: Write the failing tests** — one `it` per case, each asserting `{ ok: false, reason }` with the exact strings above (prefix match for "damaged"):
  `accepts a valid backup and maps snake_case to insert rows` (asserts `restore.binders[0].createdAt instanceof Date`, `variantStacking === true`, `visualTheme` parsed);
  `rejects non-JSON` (input `'id,name\n1,x'`); `rejects {} / [] / null`; `rejects wrong magic`;
  `rejects a newer schemaVersion` (`CURRENT_SCHEMA_VERSION + 1`); `rejects version 5` (the older-version reason);
  `rejects oversized text` (`'x'.repeat(MAX_BACKUP_BYTES + 1)`);
  `rejects an unknown column`; `rejects a bad layout`; `rejects a non-integer quantity`; `rejects quantity 0`;
  `rejects a slot index beyond the layout` (`3x3`, `slot_index: 9`); `rejects a slot pointing at a missing page`; `rejects duplicate page_index in a binder`;
  `rejects an unknown manual variant`; `rejects a visual_theme with an extra key`;
  `drops sync bookkeeping settings` (input settings has `catalogueOnboardedAt` → absent from `restore.settings`).
- [ ] **Step 2: Run** `npx jest src/lib/backup/__tests__/validate.test.ts` — expect FAIL.
- [ ] **Step 3: Implement `parseBackup`.** Hand-written validators in the style of `src/lib/import/` (no schema library). Keep per-table validators as small private functions.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat: validate and upgrade backup files`

---

### Task 4: Build a backup, and partition a restore against the local catalogue

**Files:**
- Create: `src/lib/backup/build.ts`, `src/lib/backup/missing.ts`
- Test: `src/lib/backup/__tests__/build.test.ts`, `src/lib/backup/__tests__/missing.test.ts`

**Interfaces:**
- Consumes: Task 1 types, `RestoreData` (Task 3).
- Produces:
  ```ts
  // build.ts
  export interface RawExport {
    binders: RawRow[]; pages: RawRow[]; slots: RawRow[]; collection: RawRow[];
    manualVariants: { card_id: string; manual_variants: string[] }[];
    settings: RawRow[];                       // app_settings rows {key, value}
    cardSets: { card_id: string; set_id: string; set_name: string }[];  // for referenced cards
  }
  export function summarize(data: BackupData): { binders: number; cards: number };
  export function buildBackup(raw: RawExport, meta: {
    schemaVersion: number; reason: BackupReason; now: Date; appVersion: string;
  }): BackupFile;
  // missing.ts
  export interface MissingCards { cardCount: number; setNames: string[] }
  export function partitionForCatalogue(
    restore: RestoreData, knownCardIds: ReadonlySet<string>,
  ): { restore: RestoreData; missing: MissingCards };
  export function missingCardsMessage(missing: MissingCards): string | null;
  ```
- `summarize`: `binders` = row count; `cards` = distinct `card_id` in `collection`.
- `buildBackup`: settings filtered to `USER_SETTING_KEYS`; `sets` grouped from `cardSets`, sorted by id, `cardIds` deduped; `createdAt = now.toISOString()`.
- `partitionForCatalogue`: slots whose `cardId` is unknown become empty (`cardId: null, variant: null, quantity: 1, condition: null`); collection and manual-variant rows for unknown cards are dropped; `cardCount` = distinct unknown card ids across all three; `setNames` = names of `restore.sets` entries containing them, sorted; cards in no listed set count but add no name.
- `missingCardsMessage`: `null` when `cardCount === 0`; else, with names joined `A`, `A and B`, `A, B and C`, or `A, B, C and N more sets`:
  `"12 cards from Ascended Heroes and Delta Reign aren't on this device yet. Restore this backup again after the catalogue syncs."` (singular `"1 card from …"`; with no names: `"12 cards aren't on this device yet. …"`).

- [ ] **Step 1: Write the failing tests**: `summarize counts distinct owned cards` (2 variants of one card + 1 other = 2); `buildBackup drops non-allowlisted settings`; `buildBackup groups cardSets`; `partition empties pockets of unknown cards`; `partition drops collection and manual rows of unknown cards`; `partition leaves known cards untouched`; `message names up to three sets then counts the rest`; `message is null with nothing missing`; `singular wording for one card`.
- [ ] **Step 2: Run** `npx jest src/lib/backup/__tests__/build.test.ts src/lib/backup/__tests__/missing.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** both modules.
- [ ] **Step 4: Run** — expect PASS. Also add to `validate.test.ts`: `buildBackup output round-trips through parseBackup` (JSON.stringify → ok).
- [ ] **Step 5: Commit** `feat: build backups and partition restores against the catalogue`

---

### Task 5: File naming and retention

**Files:**
- Create: `src/lib/backup/files.ts`
- Test: `src/lib/backup/__tests__/files.test.ts`

**Interfaces:**
- Consumes: `BackupReason`, `KEEP_BACKUPS` (Task 1).
- Produces:
  ```ts
  export function backupFileName(createdAt: Date, reason: BackupReason): string;
  export function parseBackupFileName(name: string): { createdAt: Date; reason: BackupReason } | null;
  export function selectForDeletion(names: string[], keep?: number, protectedName?: string): string[];
  ```
- Name: `pokebinder-backup-` + ISO time with `:` replaced by `-` + `-` + reason + `.json`, e.g. `pokebinder-backup-2026-11-25T14-03-05.000Z-manual.json`.
- `selectForDeletion`: only names that parse are candidates (junk is never deleted); sort newest first; keep the first `keep` (default `KEEP_BACKUPS`); never return `protectedName`.

- [ ] **Step 1: Write the failing tests**: `round-trips a name`; `rejects foreign names` (`'notes.json'`, `'pokebinder-backup-garbage.json'`, wrong reason); `keeps the 5 newest`; `never deletes junk`; `protects the restore source even when it is the oldest of 6` (6 files, protected = oldest → returns the second-oldest); `fewer than 5 deletes nothing`.
- [ ] **Step 2: Run** `npx jest src/lib/backup/__tests__/files.test.ts` — expect FAIL.
- [ ] **Step 3: Implement** `files.ts`.
- [ ] **Step 4: Run** — expect PASS.
- [ ] **Step 5: Commit** `feat: backup file naming and retention`

---

### Task 6: Backup service (export, files, restore transaction)

**Files:**
- Create: `src/db/backupService.ts`
- Modify: `src/state/uiStore.ts` (add `reset: () => void` → `{ lastPlacedSlotId: null, lastPlacedAt: 0 }`)

**Interfaces:**
- Consumes: everything in `src/lib/backup/`; `sqlite`, `db` from `./client`; `loadVariantSources`, `chunk` from `./variantSources`; `mergeVariants` from `../lib/tcgdex/variants`; `app.json` `expo.version` for `appVersion`.
- Produces:
  ```ts
  export function readAppliedSchemaVersion(): number | null;  // null = no __drizzle_migrations table
  export function hasUserData(): boolean;                      // any binders or collection row
  export async function createBackup(reason: BackupReason): Promise<string>; // returns file name
  export interface BackupListItem {
    fileName: string; createdAt: Date; reason: BackupReason;
    summary: { binders: number; cards: number } | null;        // null = unreadable file
  }
  export async function listBackups(): Promise<BackupListItem[]>;  // newest first, parseable names only
  export async function deleteBackup(fileName: string): Promise<void>;
  export async function shareBackup(fileName: string): Promise<void>;
  export async function pruneBackups(protectedName?: string): Promise<void>;
  export async function readBackupText(uri: string): Promise<string>; // throws the "too large" reason past MAX_BACKUP_BYTES (getInfoAsync size)
  export function backupUri(fileName: string): string;
  export interface RestoreOutcome { missing: MissingCards; preRestoreFile: string | null }
  export async function restoreBackup(restore: RestoreData, opts: { sourceFileName?: string }): Promise<RestoreOutcome>;
  ```
- **Raw export is schema-agnostic** (it must work one or more migrations behind the code, for the pre-update backup): use `sqlite.getAllSync('SELECT * FROM binders')` etc. for `binders`, `pages`, `slots`, `collection`, `app_settings`; `SELECT id, manual_variants FROM cards WHERE manual_variants != '[]'` (the column exists from version 6, the minimum), parsed to arrays; `cardSets` via `SELECT c.id, c.set_id, s.name FROM cards c JOIN sets s ON s.id = c.set_id WHERE c.id IN (…)` for the referenced card ids, chunked with `chunk()`. These are fixed SQL strings with `?` placeholders bound via `getAllSync(sql, params)`; nothing from user data is concatenated.
- `readAppliedSchemaVersion`: `sqlite_master` check for `__drizzle_migrations`, then `SELECT created_at FROM __drizzle_migrations ORDER BY created_at DESC LIMIT 1`, then `schemaVersionFor(journal whens, created_at)`.
- `createBackup`: `makeDirectoryAsync(dir, { intermediates: true })`, `buildBackup(...)`, `writeAsStringAsync`. Does not prune (callers do).
- `restoreBackup` sequence:
  1. If `hasUserData()`: `createBackup('pre-restore')` (a throw aborts; nothing changed).
  2. Known card ids: `cards.id IN (referenced ids)`, chunked.
  3. `partitionForCatalogue`.
  4. Collect `affected` card ids = currently manual-or-in-use card ids ∪ restored ones.
  5. `db.transaction((tx) => { … })` sync: delete `slots`, `pages`, `binders`, `collection`; `update cards set manual_variants = '[]' where manual_variants != '[]'`; insert binders, pages, slots, collection (chunked); set `manualVariants` per card; then `loadVariantSources(tx, affected)` and update each card's `variants` with `mergeVariants({ flags, prices, manual, inUse })`; upsert settings.
  6. `pruneBackups(opts.sourceFileName)`; `useUiStore.getState().reset()`.
- `listBackups`: `readDirectoryAsync`, keep names `parseBackupFileName` accepts; read each and `JSON.parse` in try/catch for `summary` (null on any failure).
- `shareBackup`: `Sharing.shareAsync(backupUri(name), { mimeType: 'application/json', UTI: 'public.json', dialogTitle: 'Export backup' })`.

- [ ] **Step 1: Implement** `backupService.ts` and the `uiStore` reset.
- [ ] **Step 2: Verify** `npx tsc --noEmit && npm test && npm run lint` — all pass (0 lint errors). This module can't run under Jest (expo-sqlite); it is exercised in Task 8.
- [ ] **Step 3: Commit** `feat: backup service with schema-agnostic export and atomic restore`

---

### Task 7: Pre-update backup at startup

**Files:**
- Modify: `src/db/hooks.ts` (replace `useMigrations`), `App.tsx` (error screen)

**Interfaces:**
- Consumes: `readAppliedSchemaVersion`, `hasUserData`, `createBackup`, `pruneBackups` (Task 6); `migrate` from `drizzle-orm/expo-sqlite/migrator`; `CURRENT_SCHEMA_VERSION`, `MIN_SCHEMA_VERSION` (Task 1).
- Produces: `useDbReady()` returns the existing fields plus
  ```ts
  backupError: Error | null;
  retryBackup: () => void;
  continueWithoutBackup: () => void;
  ```
- Startup sequence (one async function inside an effect, re-run by retry/continue):
  1. `v = readAppliedSchemaVersion()`.
  2. If `v !== null && v < CURRENT_SCHEMA_VERSION && v >= MIN_SCHEMA_VERSION && hasUserData() && !skip`: `await createBackup('pre-update')`; on throw set `backupError` and stop.
  3. `await migrate(db, migrations)`; on throw set `error` (existing "Database migration failed" screen).
  4. `void pruneBackups()`; set `ready`; continue with the existing `isOnboarded` / `runStartupSync` flow unchanged.
- `App.tsx`: when `backupError`, show "Couldn't save a backup before updating your data." + the error message + buttons **Retry** and **Continue without backup**.

- [ ] **Step 1: Implement** the hook change and the error screen.
- [ ] **Step 2: Verify** `npx tsc --noEmit && npm test && npm run lint && npx expo export --platform ios` — all pass.
- [ ] **Step 3: Commit** `feat: back up user data before database migrations`

---

### Task 8: Backups screen, then the full check

**Files:**
- Create: `src/features/backup/BackupsScreen.tsx`
- Modify: `src/navigation/types.ts` (`Backups: undefined`), `App.tsx` (`<Stack.Screen name="Backups" component={BackupsScreen} options={{ title: 'Backups' }} />`), `src/features/binders/BinderListScreen.tsx` (a **Backups** header link before **Checklists**), `PROGRESS.md`, `docs/architecture.md`

**Interfaces:**
- Consumes: Task 6 service, `parseBackup` (Task 3), `missingCardsMessage` (Task 4), `expo-document-picker`.
- Screen per the spec's mock-up: **Back up now**, **Restore from file…**, the one-line note "Backups here are deleted with the app (or with Expo Go). Export to Files to keep a copy.", then rows "`25 Nov 2026, 14:03` · Manual / Before restore / Before app update" and "`3 binders · 412 cards owned`" (or "Can't read this backup" when `summary` is null). Row `⋯` → Restore… / Export… / Delete (Delete asks to confirm).
- Back up now: `createBackup('manual')` then `pruneBackups()`, reload list.
- Restore (list or file): `readBackupText` → `parseBackup` → on `!ok` alert the reason → confirm alert "Replace your current binders and collection with this backup? (3 binders, 412 cards owned, from 25 Nov 2026, 14:03). A backup of your current data is saved first." with **Cancel** / **Replace** (destructive) → `restoreBackup` → `navigation.popToTop()` → alert "Backup restored." plus `missingCardsMessage` when non-null. File picker: `getDocumentAsync({ type: ['application/json', 'public.json', 'text/plain'], copyToCacheDirectory: true })`; picked files are not added to the list.
- Busy state disables the buttons while a backup/restore runs.

- [ ] **Step 1: Implement** the screen, route and header link.
- [ ] **Step 2: Verify** `npx tsc --noEmit && npm test && npm run lint && npx expo export --platform ios` — all pass.
- [ ] **Step 3: Commit** `feat: backups screen with export and restore`
- [ ] **Step 4: Security audit.** Run the `security-auditor` agent on `git diff master...HEAD`. Fix Critical findings (with a test where the fix is in `src/lib`); list the rest for the user.
- [ ] **Step 5: Simulator check (user)** — hand over this list:
  1. Back up now → a Manual row with the right counts.
  2. Change data (tick a card, move a pocket), restore the backup → data is back; a "Before restore" row appeared.
  3. Restore the "Before restore" row → the change is back (undo works).
  4. Export → share sheet → Save to Files; Restore from file… picks it → works.
  5. Make 6+ backups → only 5 rows remain; restoring the oldest of 5 keeps it.
  6. Restore a hand-edited file with `schemaVersion` 99 → the newer-version message; a renamed PNG → "isn't a PokéBinder backup"; nothing changed.
  7. Pre-update backup: in a throwaway local change (not committed), add a no-op migration (`SELECT 1;`) with `UPGRADES[6]` identity, reload → a "Before app update" row exists and the app starts; then discard the change (the DB then reports version 6 again: harmless).
  8. Simulator → phone: AirDrop/Files the exported file to the phone after it finishes onboarding, restore → binders match (also counts towards the step 8 phone pass).
- [ ] **Step 6: Docs.** `PROGRESS.md`: step 3 section (what landed, verification results, follow-ups). `docs/architecture.md`: Backups screen + data flow.
- [ ] **Step 7: Commit** `docs: record step 3 backup/restore`
