import { route } from '@forge/api';

// Can this person see the issue and comment on it? Asked as the app, because the caller (a Slack command) has no
// signed-in user and then posts as the app. Uses Jira's bulk permission check for that accountId. Fails closed.
// https://developer.atlassian.com/cloud/jira/platform/rest/v3/api-group-permissions/#api-rest-api-3-permissions-check-post
export async function canComment(client, issueKey, accountId) {
  if (!issueKey || !accountId) return false;
  try {
    const issue = await client.requestJira(route`/rest/api/3/issue/${issueKey}?fields=summary`);
    if (!issue.ok) return false;
    const id = Number((await issue.json())?.id);
    if (!id) return false;
    const res = await client.requestJira(route`/rest/api/3/permissions/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ accountId, projectPermissions: [{ issues: [id], permissions: ['BROWSE_PROJECTS', 'ADD_COMMENTS'] }] }),
    });
    if (!res.ok) return false;
    const granted = (await res.json())?.projectPermissions ?? [];
    const has = (perm) => granted.some((g) => g.permission === perm && (g.issues ?? []).map(Number).includes(id));
    return has('BROWSE_PROJECTS') && has('ADD_COMMENTS');
  } catch {
    return false;
  }
}
