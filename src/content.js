// Isolated-world content script: talks to Scaler's API (same origin, your session) and hands
// accepted solutions to the service worker. Code is always re-read from the server, never from page messages.
(() => {
  // A copy left in the page after the extension was reloaded has no runtime; the new copy takes over.
  if (!globalThis.chrome?.runtime?.id) return;
  // The service worker re-injects this file after an update; skip if a live copy already runs here.
  if (globalThis.__scalerHubAlive?.()) return;
  const alive = () => Boolean(globalThis.chrome?.runtime?.id) && globalThis.__scalerHubAlive === alive;
  globalThis.__scalerHubAlive = alive;

  const CODE_JUDGES = new Set(['code', 'code_no_template', 'sql']);
  const SYNC_JUDGES = new Set([...CODE_JUDGES, 'objective', 'maxwell']);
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

  // Scaler pages submissions (meta.total = page count); older accepted ones can sit past page 1.
  async function submissions(t, p) {
    const all = [];
    try {
      for (let page = 1; page <= 20; page++) {
        const r = await getJson(`/api/v2/tests/${t}/problems/${p}/user_submissions?page=${page}&per_page=100`);
        all.push(...r.data.map(d => d.attributes));
        if (!r.data.length || page >= (r.meta?.total ?? 1)) break;
      }
      return all;
    } catch (e) {
      if (e.status === 400) return all;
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

  const MAX_ACCEPTED = 10;
  const { htmlToMarkdown, htmlToCode } = globalThis.GreenTickMarkdown;
  const runtimeOf = s => (s.time != null ? `${s.time} ${s.time_unit || 'ms'}` : null);
  const memoryOf = s => (s.memory != null ? `${s.memory} ${s.memory_unit || 'KB'}` : null);
  const acceptedOf = subs => subs
    .filter(s => s.status === 'correct_answer' && s.submission_content)
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));

  // All reference solutions (fast > light > editorial per language); the user's language first.
  function allSolutions(cs, languageId, language) {
    const sols = { ...(cs?.editorial_solutions || {}), ...(cs?.light_solutions || {}), ...(cs?.fast_solutions || {}) };
    const family = s => String(s || '').toLowerCase().split(/[\s(]/)[0];
    const rank = id => (id === String(languageId) ? 0 : family(cs.language_names?.[id]) === family(language) ? 1 : 2);
    return Object.keys(sols)
      .filter(id => sols[id] && id !== '9999')
      .sort((a, b) => rank(a) - rank(b) || Number(a) - Number(b))
      .map(id => ({ language: cs.language_names?.[id] || `Language ${id}`, code: htmlToCode(sols[id]) }))
      .filter(s => s.code.trim());
  }

  const HINT_KEYS = {
    'hint 1': 'hint_one', 'hint 2': 'hint_two', 'hint 3': 'hint_three',
    'solution approach': 'solution_approach', 'video explanation': 'video_hint', 'complete solution': 'complete_approach',
  };

  // Free = Scaler's current deduction for this hint type is 0 (hints_description). Complete Solution is never opened by us.
  function isFree(h, hints) {
    if (h.id === hints?.complete_solution?.id || /complete solution/i.test(h.title)) return false;
    const key = HINT_KEYS[String(h.title).toLowerCase().trim()];
    return h.score_reduction === 0 || (key != null && hints?.hints_description?.[key] === 0);
  }

  // Reads hints you already opened, plus free ones if enabled in settings (that marks them "Seen" on Scaler).
  async function readHints(testId, problemId, detail, sub, problemUrl) {
    const { settings = {} } = await chrome.storage.local.get('settings');
    const freeHints = settings.freeHints !== false;
    const wanted = (detail.hints?.hints || []).filter(h => h.accessed || (freeHints && isFree(h, detail.hints)));
    const out = [];
    for (const h of wanted) {
      try {
        const a = (await getJson(`/api/v2/tests/${testId}/problems/${problemId}/hints/${h.id}`)).data.attributes;
        const html = String(a.markdown_content || '');
        out.push({
          title: a.title || h.title,
          // Video URLs are pre-signed and expire after a few days.
          markdown: /X-Amz-Signature/i.test(html) ? `[Watch the video explanation on Scaler](${problemUrl}/hints)` : htmlToMarkdown(html),
          solutions: a.complete_solution ? allSolutions(a.complete_solution, sub.programming_language_id, sub.programming_language) : [],
        });
      } catch { /* hint not readable: skip */ }
    }
    return out;
  }

  // MCQ: options come with the problem, the submission holds the chosen ones ("[\"601\"]").
  function mcqOf(meta, sub) {
    let chosen;
    try { chosen = JSON.parse(sub.submission_content); } catch { chosen = [sub.submission_content]; }
    const list = v => (Array.isArray(v) ? v : [v]).filter(x => x != null).map(x => htmlToMarkdown(String(x)).trim() || String(x));
    return { options: list(meta?.answer || []).slice(0, 50), chosen: list(chosen).slice(0, 50), multiple: Boolean(meta?.multiple_answer) };
  }

  // Only https, never credentials in the URL.
  function safeUrl(u) {
    try {
      const url = new URL(String(u || '').trim());
      if (url.protocol !== 'https:') return '';
      url.username = '';
      url.password = '';
      return url.toString();
    } catch {
      return '';
    }
  }

  // Maxwell: the submission is a small YAML note about the commit in the project's own repository.
  function projectOf(sub) {
    const text = String(sub.submission_content || '');
    const field = name => (new RegExp(`^:${name}:\\s*(.*)$`, 'm').exec(text) || [])[1]?.trim() || '';
    const message = (/^:message:\s*'([\s\S]*?)'\s*$/m.exec(text) || /^:message:\s*(.*)$/m.exec(text) || [])[1] || '';
    return {
      repoUrl: safeUrl(field('repo_url')),
      commit: /^[0-9a-f]{7,40}$/i.test(field('commit_hash')) ? field('commit_hash') : '',
      message: message.replace(/''/g, "'").trim().split('\n')[0].slice(0, 200),
    };
  }

  // `subs` = all submissions of the problem; the newest accepted one is the main solution.
  async function buildItem({ classId, testId, problemId, subs }) {
    const accepted = acceptedOf(subs).slice(0, MAX_ACCEPTED);
    const sub = accepted[0];
    if (!sub) throw new Error('No accepted submission.');
    const [meta, list, detail] = await Promise.all([classMeta(classId), testProblems(testId), problemDetail(testId, problemId)]);
    const row = list.find(x => x.problem_id === problemId) || {};
    const kind = kindOf(meta, testId);
    const url = `https://www.scaler.com/academy/mentee-dashboard/class/${classId}/${kind}/problems/${problemId}`;
    const hints = await readHints(testId, problemId, detail, sub, url);
    const judge = row.judge_type || detail.meta?.judge_type || '';
    const mcq = judge === 'objective' ? mcqOf(detail.meta, sub) : null;
    const project = judge === 'maxwell' ? projectOf(sub) : null;
    const special = mcq || project;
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
      judge,
      maxScore: row.total_score ?? detail.meta?.max_score ?? null,
      statement: htmlToMarkdown(detail.meta?.article?.content) || detail.meta?.markdown_content || '',
      hints,
      mcq,
      project,
      language: mcq ? 'Multiple choice' : project ? 'Project' : sub.programming_language || '',
      code: mcq ? mcq.chosen.join('\n') : project ? [project.repoUrl, project.commit].join('\n') : sub.submission_content || '',
      acceptedAt: sub.created_at,
      runtime: special ? null : runtimeOf(sub),
      memory: special ? null : memoryOf(sub),
      score: sub.score ?? null,
      submissionId: sub.id,
      attempts: subs.length,
      acceptedCount: acceptedOf(subs).length,
      accepted: special ? [] : accepted.reverse().map(s => ({
        id: s.id,
        language: s.programming_language || '',
        code: s.submission_content,
        acceptedAt: s.created_at,
        runtime: runtimeOf(s),
        memory: memoryOf(s),
      })),
      url,
    };
  }

  // An outdated copy stops silently; the re-injected copy takes over.
  class Stale extends Error {}

  function send(msg) {
    if (!alive()) return Promise.reject(new Stale('stale'));
    return chrome.runtime.sendMessage(msg);
  }

  function toast(text, ok = true) {
    const el = document.createElement('div');
    el.setAttribute('role', ok ? 'status' : 'alert');
    Object.assign(el.style, {
      position: 'fixed', right: '20px', bottom: '20px', zIndex: 2147483647, padding: '10px 14px',
      borderRadius: '8px', font: '13px/1.4 system-ui, sans-serif', color: '#fff',
      background: ok ? '#1f883d' : '#cf222e', boxShadow: '0 4px 14px rgba(0,0,0,.25)',
    });
    (document.body || document.documentElement).appendChild(el);
    // Text after insertion so screen readers announce the live region.
    requestAnimationFrame(() => { el.textContent = text; });
    setTimeout(() => el.remove(), 5000);
  }

  // Live sync after a Submit: from the page hook (has the submission id) or from the button click.
  const watching = new Set();
  async function watchSubmission({ testId, problemId, submissionId = null, evaluationId = null, at }) {
    const key = `${testId}-${problemId}`;
    if (watching.has(key)) return;
    watching.add(key);
    try {
      for (let i = 0; i < 48 && alive(); i++) {
        await sleep(2500);
        const subs = await submissions(testId, problemId);
        const sub = subs.find(s => s.id === submissionId || s.id === evaluationId)
          || (subs[0] && Date.parse(subs[0].created_at) >= at - 30000 ? subs[0] : null);
        if (!sub || PENDING.has(sub.status)) continue;
        if (sub.status !== 'correct_answer') return;
        const classId = await resolveClass(testId, problemId);
        const item = await buildItem({ classId, testId, problemId, subs });
        const r = await send({ type: 'enqueue', items: [item] });
        if (!r?.ok) toast(`GreenTick: ${r?.error || 'not synced'}`, false);
        else if (r.queued) toast('GreenTick: accepted, syncing to GitHub…');
        return;
      }
    } catch (e) {
      if (!(e instanceof Stale)) toast(`GreenTick: ${e.message}`, false);
    } finally {
      watching.delete(key);
    }
  }

  window.addEventListener('message', e => {
    if (e.source !== window || e.origin !== location.origin || !alive()) return;
    const d = e.data;
    if (d?.source !== 'greentick' || d.type !== 'submit') return;
    if (!Number.isInteger(d.testId) || !Number.isInteger(d.problemId)) return;
    watchSubmission(d);
  });

  async function currentProblem() {
    const m = /\/class\/(\d+)\/(assignment|homework)\/problems\/(\d+)/.exec(location.pathname);
    if (!m) return null;
    const classId = Number(m[1]);
    const meta = await classMeta(classId);
    const testId = (m[2] === 'homework' ? meta.homework : meta.assignment)?.test_id;
    return testId ? { classId, testId, problemId: Number(m[3]) } : null;
  }

  // Works even when the page hook was not there at page load (e.g. right after an update).
  document.addEventListener('click', e => {
    if (!alive()) return;
    const button = e.target instanceof Element ? e.target.closest('button') : null;
    if (button?.textContent.trim() !== 'Submit') return;
    const at = Date.now();
    currentProblem().then(p => p && watchSubmission({ ...p, at })).catch(() => {});
  }, true);

  // "Sync this problem" from the popup.
  async function syncCurrent() {
    const p = await currentProblem();
    if (!p) throw new Error('Open a Scaler problem page first.');
    const { classId, testId, problemId } = p;
    const subs = await submissions(testId, problemId);
    if (!acceptedOf(subs).length) throw new Error('No accepted submission for this problem yet.');
    const item = await buildItem({ classId, testId, problemId, subs });
    const r = await send({ type: 'enqueue', items: [item] });
    if (!r?.ok) throw new Error(r?.error || 'Not queued');
    return { queued: r.queued, title: item.title };
  }

  // Backfill: every solved coding problem in your course. Progress is saved so another
  // (re-injected or reloaded) copy can resume it; already synced or queued problems are skipped.
  const STALE_AFTER = 20000;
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
      const todo = Object.values(data.problems).filter(p => p.status === 'solved' && SYNC_JUDGES.has(p.judge));
      state.total = todo.length;
      await report();
      let batch = [];
      for (const p of todo) {
        if (!alive()) throw new Stale('stale');
        try {
          const meta = await classMeta(p.sbat_id);
          const testId = (p.type === 'homework_assignment' ? meta.homework : meta.assignment)?.test_id;
          const key = `${testId}-${p.ib_problem_id}`;
          if (!testId || have.has(key)) {
            state.skipped++;
          } else {
            const subs = await submissions(testId, p.ib_problem_id);
            if (!acceptedOf(subs).length) {
              state.skipped++;
            } else {
              batch.push(await buildItem({ classId: p.sbat_id, testId, problemId: p.ib_problem_id, subs }));
              await sleep(300);
            }
          }
        } catch (e) {
          if (e instanceof Stale) throw e;
          state.failed++;
          state.lastError = `${p.name}: ${e.message}`;
        }
        state.done++;
        if (batch.length >= 10) {
          const r = await send({ type: 'enqueue', items: batch });
          state.queued += r?.queued || 0;
          batch = [];
        }
        await report();
      }
      if (batch.length) {
        const r = await send({ type: 'enqueue', items: batch });
        state.queued += r?.queued || 0;
      }
      state.state = 'done';
    } catch (e) {
      if (e instanceof Stale) return;
      state.state = 'error';
      state.lastError = e.message;
    } finally {
      backfilling = false;
      await report();
    }
  }

  async function resumeBackfill() {
    await sleep(STALE_AFTER + Math.random() * 5000);
    if (!alive() || backfilling) return;
    const { backfill: b } = await chrome.storage.local.get('backfill');
    if (b?.state === 'running' && Date.now() - (b.at || 0) > STALE_AFTER) backfill();
  }

  chrome.runtime.onMessage?.addListener((msg, _sender, reply) => {
    if (msg?.type === 'synced') {
      toast(`GreenTick: "${msg.title}" pushed to GitHub`);
    } else if (msg?.type === 'sync-error') {
      toast(`GreenTick: ${msg.error}`, false);
    } else if (msg?.type === 'sync-current') {
      syncCurrent().then(r => reply({ ok: true, ...r }), e => reply({ ok: false, error: e.message }));
      return true;
    } else if (msg?.type === 'backfill') {
      backfill();
      reply({ ok: true });
    }
    return false;
  });

  resumeBackfill();
})();
