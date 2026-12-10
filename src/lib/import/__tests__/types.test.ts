import { readFileSync } from 'fs';
import { join } from 'path';

describe('import types module', () => {
  // types.ts is the shared vocabulary; importing back from resolve.ts made a cycle.
  it('imports nothing from the modules that use it', () => {
    const source = readFileSync(join(__dirname, '../types.ts'), 'utf8');
    expect(source).not.toMatch(/from '\.\/(resolve|formats|display|block)'/);
  });
});
