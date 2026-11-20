import { readdirSync, readFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';

// The mocks give both shapes, so only a source check catches a default import (undefined once Forge bundles it).
describe('@forge/kvs import', () => {
  it('uses the named kvs export everywhere in src', () => {
    const files = readdirSync('src').filter((f) => f.endsWith('.js'));
    const defaults = files.filter((f) => /import\s+kvs\b[^;]*from\s+'@forge\/kvs'/.test(readFileSync(`src/${f}`, 'utf8')));
    expect(defaults).toEqual([]);
  });
});
