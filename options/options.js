import { pollForToken, startDeviceFlow } from '../src/auth.js';
import { GITHUB_CLIENT_ID, GITHUB_SCOPE } from '../src/config.js';
import { GitHub } from '../src/github.js';

const $ = id => document.getElementById(id);
const NAME = /^[A-Za-z0-9_.-]+$/;
const BRANCH = /^[A-Za-z0-9_./-]+$/;
let device = null;
let abort = null;

const load = async () => (await chrome.storage.local.get('config')).config || {};
const say = text => { $('result').textContent = text; };

// A different repository starts with an empty sync history.
async function save(config) {
  const old = await load();
  const moved = old.owner !== config.owner || old.repo !== config.repo;
  if (moved) await chrome.storage.local.remove(['synced', 'index']);
  await chrome.storage.local.set({ config, lastError: null });
}

function connectedText(r) {
  return `Connected to ${r.fullName} (${r.private ? 'private' : 'PUBLIC'}).`
    + (r.private ? '' : ' Consider making it private: Scaler assignments are graded.');
}

async function render() {
  const c = await load();
  const oauth = c.auth === 'oauth' && c.token;
  $('oauth').hidden = !GITHUB_CLIENT_ID;
  $('signedOut').hidden = Boolean(oauth);
  $('signedIn').hidden = !oauth;
  $('repoSection').hidden = !oauth;
  $('login').textContent = c.login ? `@${c.login}` : '';
  if (GITHUB_CLIENT_ID) $('revoke').href = `https://github.com/settings/connections/applications/${GITHUB_CLIENT_ID}`;
  if (c.repo) $('repoName').value = c.repo;
  $('status').textContent = c.token && c.owner && c.repo
    ? `Syncing to ${c.owner}/${c.repo} (${c.branch || 'main'}).`
    : 'Not connected.';
  if (c.auth !== 'oauth' && c.token) {
    $('token').value = c.token;
    $('owner').value = c.owner || '';
    $('repo').value = c.repo || '';
    $('branch').value = c.branch || 'main';
  }
  $('advanced').open = !GITHUB_CLIENT_ID || (c.auth !== 'oauth' && Boolean(c.token));
}

$('signIn').addEventListener('click', async () => {
  say('');
  try {
    device = await startDeviceFlow(GITHUB_CLIENT_ID, GITHUB_SCOPE);
    $('userCode').textContent = device.user_code;
    $('device').hidden = false;
    $('signIn').hidden = true;
    abort = new AbortController();
    const token = await pollForToken(GITHUB_CLIENT_ID, device, abort.signal);
    const login = await new GitHub({ token }).login();
    const old = await load();
    const keep = old.owner === login && old.repo ? { repo: old.repo, branch: old.branch || 'main' } : { repo: '', branch: 'main' };
    await save({ auth: 'oauth', token, login, owner: login, ...keep });
    say(keep.repo ? `Signed in as @${login}. Still syncing to ${login}/${keep.repo}.` : `Signed in as @${login}. Now choose your solutions repository.`);
  } catch (e) {
    say(e.message);
  } finally {
    device = null;
    $('device').hidden = true;
    $('signIn').hidden = false;
    render();
  }
});

$('openGitHub').addEventListener('click', async () => {
  if (!device) return;
  await navigator.clipboard.writeText(device.user_code).catch(() => {});
  chrome.tabs.create({ url: device.verification_uri });
});

$('cancel').addEventListener('click', () => abort?.abort());

$('signOut').addEventListener('click', async () => {
  await chrome.storage.local.remove('config');
  say('Signed out. To remove the app completely, also revoke it on GitHub.');
  render();
});

$('repoForm').addEventListener('submit', async e => {
  e.preventDefault();
  const c = await load();
  const repo = $('repoName').value.trim();
  if (!NAME.test(repo)) return say('The repository name contains invalid characters.');
  say('Checking repository...');
  try {
    const gh = new GitHub({ token: c.token, owner: c.login, repo });
    const r = await gh.ensureRepo({ isPrivate: $('private').checked });
    await save({ ...c, owner: c.login, repo, branch: r.defaultBranch || 'main' });
    say(`${r.created ? 'Created' : 'Using'} ${r.fullName}. ${connectedText(r)}`);
  } catch (err) {
    say(`Not saved: ${err.message}`);
  }
  render();
});

$('patForm').addEventListener('submit', async e => {
  e.preventDefault();
  const next = {
    auth: 'pat',
    token: $('token').value.trim(),
    owner: $('owner').value.trim(),
    repo: $('repo').value.trim(),
    branch: $('branch').value.trim() || 'main',
  };
  if (!NAME.test(next.owner) || !NAME.test(next.repo) || !BRANCH.test(next.branch) || next.branch.includes('..')) {
    return say('Owner, repository or branch contains invalid characters.');
  }
  say('Testing...');
  try {
    const r = await new GitHub(next).checkAccess();
    await save(next);
    say(`Saved. ${connectedText(r)}`);
  } catch (err) {
    say(`Not saved: ${err.message}`);
  }
  render();
});

$('freeHints').addEventListener('change', async () => {
  const { settings = {} } = await chrome.storage.local.get('settings');
  await chrome.storage.local.set({ settings: { ...settings, freeHints: $('freeHints').checked } });
  say($('freeHints').checked ? 'Free hints will be synced.' : 'Only hints you opened yourself will be synced.');
});

chrome.storage.local.get('settings').then(({ settings = {} }) => { $('freeHints').checked = settings.freeHints !== false; });

render();
