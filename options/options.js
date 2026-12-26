const $ = id => document.getElementById(id);
const NAME = /^[A-Za-z0-9_.-]+$/;
const BRANCH = /^[A-Za-z0-9_./-]+$/;

const { config } = await chrome.storage.local.get('config');
if (config) {
  $('token').value = config.token || '';
  $('owner').value = config.owner || '';
  $('repo').value = config.repo || '';
  $('branch').value = config.branch || 'main';
}

$('form').addEventListener('submit', async e => {
  e.preventDefault();
  const next = {
    token: $('token').value.trim(),
    owner: $('owner').value.trim(),
    repo: $('repo').value.trim(),
    branch: $('branch').value.trim() || 'main',
  };
  if (!NAME.test(next.owner) || !NAME.test(next.repo) || !BRANCH.test(next.branch) || next.branch.includes('..')) {
    $('result').textContent = 'Owner, repository or branch contains invalid characters.';
    return;
  }
  $('result').textContent = 'Testing...';
  const r = await chrome.runtime.sendMessage({ type: 'test-config', config: next });
  if (!r.ok) {
    $('result').textContent = `Not saved: ${r.error}`;
    return;
  }
  await chrome.storage.local.set({ config: next, lastError: null });
  $('result').textContent = `Saved. Connected to ${r.fullName} (${r.private ? 'private' : 'PUBLIC'}).`
    + (r.private ? '' : ' Consider making it private: Scaler assignments are graded.');
});
