const $ = id => document.getElementById(id);

async function activeScalerTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab?.url?.startsWith('https://www.scaler.com/academy/') ? tab : null;
}

function when(iso) {
  return iso ? new Date(iso).toLocaleString() : '-';
}

async function render() {
  const s = await chrome.runtime.sendMessage({ type: 'status' });
  $('repo').textContent = s.configured ? `${s.repo} (${s.branch})` : 'Not connected - open Settings';
  $('synced').textContent = s.synced;
  $('queued').textContent = s.queued;
  $('lastSync').textContent = when(s.lastSync);
  $('error').hidden = !s.lastError;
  $('error').textContent = s.lastError ? s.lastError.message : '';
  if (s.repo) {
    $('repoLink').href = `https://github.com/${s.repo}`;
    $('repoLink').hidden = false;
  }
  const b = s.backfill;
  $('backfill').hidden = !b;
  if (b) {
    const state = b.state === 'running' && Date.now() - (b.at || 0) > 120000 ? 'stopped' : b.state;
    $('backfill').textContent = `Backfill ${state}: ${b.done}/${b.total} checked, ${b.queued} queued, ${b.skipped} skipped, ${b.failed} failed`
      + (b.lastError ? ` (last error: ${b.lastError})` : '');
  }
}

function tabLoaded(tabId) {
  return new Promise(resolve => {
    const done = (id, info) => {
      if (id !== tabId || info.status !== 'complete') return;
      chrome.tabs.onUpdated.removeListener(done);
      resolve();
    };
    chrome.tabs.onUpdated.addListener(done);
  });
}

// After an extension update the tab has no content script until it is reloaded.
async function toTab(type) {
  const tab = await activeScalerTab();
  if (!tab) throw new Error('Open a Scaler Academy page in this tab first.');
  try {
    return await chrome.tabs.sendMessage(tab.id, { type });
  } catch (e) {
    if (!/Receiving end does not exist|Could not establish connection/i.test(e.message)) throw e;
    $('message').textContent = 'Reloading the Scaler tab...';
    const loaded = tabLoaded(tab.id);
    await chrome.tabs.reload(tab.id);
    await loaded;
    return chrome.tabs.sendMessage(tab.id, { type });
  }
}

$('syncCurrent').addEventListener('click', async () => {
  $('message').textContent = 'Looking for your accepted submission...';
  try {
    const r = await toTab('sync-current');
    $('message').textContent = r.ok ? (r.queued ? `Queued "${r.title}".` : `"${r.title}" is already up to date.`) : r.error;
  } catch (e) {
    $('message').textContent = e.message;
  }
  render();
});

$('backfillBtn').addEventListener('click', async () => {
  try {
    await toTab('backfill');
    $('message').textContent = 'Backfill started. Keep the Scaler tab open.';
  } catch (e) {
    $('message').textContent = e.message;
  }
});

$('retry').addEventListener('click', async () => {
  $('message').textContent = 'Pushing queue...';
  const r = await chrome.runtime.sendMessage({ type: 'flush' });
  $('message').textContent = r.ok ? 'Done.' : r.error;
  render();
});

chrome.storage.onChanged.addListener(render);
render();
