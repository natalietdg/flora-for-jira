import { describe, expect, it, vi } from 'vitest';

vi.mock('@forge/api', () => ({ route: (s, ...v) => s.reduce((a, x, i) => a + x + (v[i] ?? ''), '') }));
const { canComment } = await import('../src/permissions.js');

const json = (body, ok = true) => ({ ok, json: async () => body });
const fake = (perms, { issueOk = true } = {}) => ({
  requestJira: vi.fn(async (path, init) => (path.includes('/permissions/check') ? json({ projectPermissions: perms }) : json({ id: '10042' }, issueOk))),
});

describe('canComment', () => {
  it('is true only when the person can both browse and comment on that issue', async () => {
    const c = fake([{ permission: 'BROWSE_PROJECTS', issues: [10042] }, { permission: 'ADD_COMMENTS', issues: [10042] }]);
    expect(await canComment(c, 'KAN-9', 'acc-1')).toBe(true);
    const body = JSON.parse(c.requestJira.mock.calls[1][1].body);
    expect(body).toEqual({ accountId: 'acc-1', projectPermissions: [{ issues: [10042], permissions: ['BROWSE_PROJECTS', 'ADD_COMMENTS'] }] });
  });
  it('is false when either permission is missing for that issue', async () => {
    expect(await canComment(fake([{ permission: 'BROWSE_PROJECTS', issues: [10042] }, { permission: 'ADD_COMMENTS', issues: [] }]), 'KAN-9', 'acc-1')).toBe(false);
    expect(await canComment(fake([{ permission: 'ADD_COMMENTS', issues: [10042] }]), 'KAN-9', 'acc-1')).toBe(false);
  });
  it('fails closed on a missing issue, an error, or no account', async () => {
    expect(await canComment(fake([], { issueOk: false }), 'KAN-9', 'acc-1')).toBe(false);
    expect(await canComment({ requestJira: async () => { throw new Error('down'); } }, 'KAN-9', 'acc-1')).toBe(false);
    expect(await canComment(fake([]), 'KAN-9', undefined)).toBe(false);
  });
});
