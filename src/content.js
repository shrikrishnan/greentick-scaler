// Isolated-world content script: talks to Scaler's API (same origin, your session) and hands
// accepted solutions to the service worker. Code is always re-read from the server, never from page messages.
(() => {
  const CODE_JUDGES = new Set(['code', 'code_no_template', 'sql']);
  const PENDING = new Set(['not_running', 'running', 'queued', 'in_queue', 'pending', 'processing', 'judging', 'evaluating']);
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  async function getJson(url) {
    const r = await fetch(url, { credentials: 'same-origin', headers: { accept: 'application/json' } });
    if (!r.ok) {
      const e = new Error(`Scaler ${r.status} for ${url}`);
      e.status = r.status;
      throw e;
    }
    return r.json();
  }

  const cache = new Map();
  function once(key, load) {
    if (!cache.has(key)) cache.set(key, load().catch(e => { cache.delete(key); throw e; }));
    return cache.get(key);
  }

  const classMeta = id => once(`class:${id}`, () => getJson(`/api/v2/classroom/${id}/meta`)).then(r => r.data.attributes);
  const testProblems = id => once(`test:${id}`, () => getJson(`/api/v2/tests/${id}/problems/`)).then(r => r.data.map(d => d.attributes));
  const problemsData = () => once('problems-data', () => getJson('/academy/mentee/problems-data'));
  const problemDetail = (t, p) => getJson(`/api/v2/tests/${t}/problems/${p}/`);

  async function submissions(t, p) {
    try {
      const r = await getJson(`/api/v2/tests/${t}/problems/${p}/user_submissions?page=1&per_page=100`);
      return r.data.map(d => d.attributes);
    } catch (e) {
      if (e.status === 400) return [];
      throw e;
    }
  }

  function kindOf(meta, testId) {
    return meta.homework?.test_id === testId ? 'homework' : 'assignment';
  }

  async function resolveClass(testId, problemId) {
    const m = /\/class\/(\d+)\//.exec(location.pathname);
    if (m) return Number(m[1]);
    const data = await problemsData();
    for (const p of Object.values(data.problems)) {
      if (p.ib_problem_id !== problemId) continue;
      const meta = await classMeta(p.sbat_id);
      if (meta.assignment?.test_id === testId || meta.homework?.test_id === testId) return p.sbat_id;
    }
    throw new Error(`Class not found for test ${testId}`);
  }

  async function buildItem({ classId, testId, problemId, sub }) {
    const [meta, list, detail] = await Promise.all([classMeta(classId), testProblems(testId), problemDetail(testId, problemId)]);
    const row = list.find(x => x.problem_id === problemId) || {};
    const kind = kindOf(meta, testId);
    return {
      key: `${testId}-${problemId}`,
      testId,
      problemId,
      classId,
      kind,
      module: meta.academy_module?.name || '',
      classTitle: meta.current_topic?.title || '',
      day: meta.current_topic?.day_number ?? null,
      title: row.title || detail.meta?.statement || `Problem ${problemId}`,
      slug: row.slug || detail.slug || '',
      topic: row.topic_name || '',
      difficulty: row.difficulty_level || detail.meta?.difficulty_level || '',
      judge: row.judge_type || detail.meta?.judge_type || '',
      maxScore: row.total_score ?? detail.meta?.max_score ?? null,
      statement: detail.meta?.markdown_content || '',
      language: sub.programming_language || '',
      code: sub.submission_content || '',
      acceptedAt: sub.created_at,
      runtime: sub.time != null ? `${sub.time} ${sub.time_unit || 'ms'}` : null,
      memory: sub.memory != null ? `${sub.memory} ${sub.memory_unit || 'KB'}` : null,
      score: sub.score ?? null,
      submissionId: sub.id,
      url: `https://www.scaler.com/academy/mentee-dashboard/class/${classId}/${kind}/problems/${problemId}`,
    };
  }

  // After the extension is reloaded or updated, this old copy can no longer reach chrome.* APIs.
  const alive = () => Boolean(globalThis.chrome?.runtime?.id);
  const STALE = 'ScalerHub was updated. Reload this page (F5) to continue.';

  function send(msg) {
    if (!alive()) return Promise.reject(new Error(STALE));
    return chrome.runtime.sendMessage(msg);
  }

  function toast(text, ok = true) {
    const el = document.createElement('div');
    el.textContent = text;
    Object.assign(el.style, {
      position: 'fixed', right: '20px', bottom: '20px', zIndex: 2147483647, padding: '10px 14px',
      borderRadius: '8px', font: '13px/1.4 system-ui, sans-serif', color: '#fff',
      background: ok ? '#1f883d' : '#cf222e', boxShadow: '0 4px 14px rgba(0,0,0,.25)',
    });
    (document.body || document.documentElement).appendChild(el);
    setTimeout(() => el.remove(), 5000);
  }

  // Live sync after a Submit click.
  const watching = new Set();
  async function onSubmit({ testId, problemId, submissionId, evaluationId, at }) {
    const key = `${testId}-${problemId}-${submissionId}`;
    if (watching.has(key)) return;
    watching.add(key);
    try {
      for (let i = 0; i < 48; i++) {
        await sleep(2500);
        const subs = await submissions(testId, problemId);
        const sub = subs.find(s => s.id === submissionId || s.id === evaluationId)
          || (subs[0] && Date.parse(subs[0].created_at) >= at - 120000 ? subs[0] : null);
        if (!sub || PENDING.has(sub.status)) continue;
        if (sub.status !== 'correct_answer') return;
        const classId = await resolveClass(testId, problemId);
        const item = await buildItem({ classId, testId, problemId, sub });
        const r = await send({ type: 'enqueue', items: [item] });
        if (!r?.ok) toast(`ScalerHub: ${r?.error || 'not synced'}`, false);
        else if (r.queued) toast('ScalerHub: accepted, syncing to GitHub...');
        return;
      }
    } catch (e) {
      toast(`ScalerHub: ${e.message}`, false);
    } finally {
      watching.delete(key);
    }
  }

  window.addEventListener('message', e => {
    if (e.source !== window || e.origin !== location.origin) return;
    const d = e.data;
    if (d?.source !== 'scalerhub' || d.type !== 'submit') return;
    if (!Number.isInteger(d.testId) || !Number.isInteger(d.problemId)) return;
    if (!alive()) return toast(STALE, false);
    onSubmit(d);
  });

  // "Sync this problem" from the popup.
  async function syncCurrent() {
    const m = /\/class\/(\d+)\/(assignment|homework)\/problems\/(\d+)/.exec(location.pathname);
    if (!m) throw new Error('Open a Scaler problem page first.');
    const classId = Number(m[1]);
    const problemId = Number(m[3]);
    const meta = await classMeta(classId);
    const testId = (m[2] === 'homework' ? meta.homework : meta.assignment)?.test_id;
    if (!testId) throw new Error('Test id not found for this class.');
    const sub = (await submissions(testId, problemId)).find(s => s.status === 'correct_answer');
    if (!sub) throw new Error('No accepted submission for this problem yet.');
    const item = await buildItem({ classId, testId, problemId, sub });
    const r = await send({ type: 'enqueue', items: [item] });
    if (!r?.ok) throw new Error(r?.error || 'Not queued');
    return { queued: r.queued, title: item.title };
  }

  // Backfill: every solved coding problem in your course.
  let backfilling = false;
  async function backfill() {
    if (backfilling) return;
    backfilling = true;
    const state = { state: 'running', total: 0, done: 0, queued: 0, skipped: 0, failed: 0, lastError: null };
    const report = () => (alive() ? chrome.storage.local.set({ backfill: { ...state, at: Date.now() } }).catch(() => {}) : Promise.resolve());
    try {
      const { keys = [] } = await send({ type: 'synced-keys' });
      const have = new Set(keys);
      const data = await problemsData();
      const todo = Object.values(data.problems).filter(p => p.status === 'solved' && CODE_JUDGES.has(p.judge));
      state.total = todo.length;
      await report();
      let batch = [];
      for (const p of todo) {
        if (!alive()) throw new Error(STALE);
        try {
          const meta = await classMeta(p.sbat_id);
          const testId = (p.type === 'homework_assignment' ? meta.homework : meta.assignment)?.test_id;
          const key = `${testId}-${p.ib_problem_id}`;
          if (!testId || have.has(key)) {
            state.skipped++;
          } else {
            const sub = (await submissions(testId, p.ib_problem_id)).find(s => s.status === 'correct_answer');
            if (!sub) {
              state.skipped++;
            } else {
              batch.push(await buildItem({ classId: p.sbat_id, testId, problemId: p.ib_problem_id, sub }));
              await sleep(300);
            }
          }
        } catch (e) {
          state.failed++;
          state.lastError = `${p.name}: ${e.message}`;
        }
        state.done++;
        if (batch.length >= 10) {
          const r = await send({ type: 'enqueue', items: batch });
          state.queued += r?.queued || 0;
          batch = [];
        }
        if (state.done % 5 === 0) await report();
      }
      if (batch.length) {
        const r = await send({ type: 'enqueue', items: batch });
        state.queued += r?.queued || 0;
      }
      state.state = 'done';
    } catch (e) {
      state.state = 'error';
      state.lastError = e.message;
      if (!alive()) toast(STALE, false);
    } finally {
      backfilling = false;
      await report();
    }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg?.type === 'synced') {
      toast(`ScalerHub: "${msg.title}" pushed to GitHub`);
    } else if (msg?.type === 'sync-error') {
      toast(`ScalerHub: ${msg.error}`, false);
    } else if (msg?.type === 'sync-current') {
      syncCurrent().then(r => reply({ ok: true, ...r }), e => reply({ ok: false, error: e.message }));
      return true;
    } else if (msg?.type === 'backfill') {
      backfill();
      reply({ ok: true });
    }
    return false;
  });
})();
