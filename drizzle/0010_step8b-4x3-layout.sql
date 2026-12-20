-- No-op on purpose. The 4x3 binder layout needs no schema change (binders.layout has no CHECK constraint).
-- The migration only moves the backup schema version (the journal entry count), so an older app
-- refuses a backup holding a 4x3 binder as "made by a newer version" instead of calling it damaged.
-- SELECT 1 keeps the file from being comment-only: SQLite compiles comment-only text to a NULL
-- statement and expo-sqlite crashes on it (Expo Go segfault at launch).
SELECT 1;
