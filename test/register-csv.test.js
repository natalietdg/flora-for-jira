// Round 10: the register CSV never has an empty "Recorded by".
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { T, comment, fetch, jira, plain, resetFake, secrets } from './fake-forge.js';

vi.mock('@forge/api', async () => (await import('./fake-forge.js')).forgeApi);
vi.mock('@forge/kvs', async () => (await import('./fake-forge.js')).forgeKvs);
const { decisionsCsv } = await import('../src/states.js');

beforeEach(resetFake);

describe('register CSV', () => {
  it('"Recorded by" falls back to who wrote the decision, never empty', () => {
    const csv = decisionsCsv([{ key: 'PAY-412', project: 'PAY', text: 'x', who: 'Arjun', at: T(4) }]);
    const [header, row] = csv.split('\r\n');
    const col = header.split(',').indexOf('Recorded by');
    expect(row.split(',')[col]).toBe('Arjun');
  });
});
