import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const DRIZZLE_DIR = join(__dirname, '..', '..', '..', 'drizzle');

function stripSqlComments(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/--[^\n]*/g, '');
}

// SQLite compiles comment-only text to a NULL statement while reporting success,
// and expo-sqlite then calls sqlite3_clear_bindings(NULL): Expo Go segfaults at
// launch while migrating. node:sqlite tolerates it, so only this test catches it.
describe('drizzle migration files', () => {
  const files = readdirSync(DRIZZLE_DIR)
    .filter((file) => /^\d{4}_.*\.sql$/.test(file))
    .sort();

  it('finds the migration files', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)('%s has real SQL in every statement chunk', (file) => {
    const text = readFileSync(join(DRIZZLE_DIR, file), 'utf8');
    // Same split drizzle's expo migrator uses; it runs every chunk, even an empty trailing one.
    const chunks = text.split('--> statement-breakpoint');
    chunks.forEach((chunk, index) => {
      expect({ file, index, sql: stripSqlComments(chunk).trim() }).not.toEqual(
        expect.objectContaining({ sql: '' }),
      );
    });
  });
});
