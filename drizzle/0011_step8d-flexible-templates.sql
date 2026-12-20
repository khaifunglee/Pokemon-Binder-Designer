-- No schema change. Template scopes gain Pokemon scopes and "extras", and this migration only moves
-- the schema version so an older app refuses a backup holding them as coming from a newer app.
-- SELECT 1 keeps the file from being comment-only: SQLite compiles comment-only text to a NULL
-- statement and expo-sqlite crashes on it (Expo Go segfault at launch).
SELECT 1;
