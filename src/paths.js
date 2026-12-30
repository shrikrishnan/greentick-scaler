// Pure helpers (no chrome.* APIs) so they can be unit-tested with `node --test`.

const LANGUAGE_EXT = [
  [/c\+\+|cpp/i, 'cpp'],
  [/c#|\.net/i, 'cs'],
  [/objective-c/i, 'm'],
  [/javascript|node/i, 'js'],
  [/typescript/i, 'ts'],
  [/python/i, 'py'],
  [/kotlin/i, 'kt'],
  [/scala/i, 'scala'],
  [/java/i, 'java'],
  [/swift/i, 'swift'],
  [/ruby/i, 'rb'],
  [/php/i, 'php'],
  [/\bgo\b|golang/i, 'go'],
  [/elixir/i, 'ex'],
  [/rust/i, 'rs'],
  [/sql/i, 'sql'],
  [/^c\b/i, 'c'],
];

export function languageExt(language, judge) {
  if (judge === 'sql') return 'sql';
  for (const [re, ext] of LANGUAGE_EXT) if (re.test(language || '')) return ext;
  return 'txt';
}

export function slugify(text, max = 60) {
  return String(text || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, max)
    .replace(/-+$/g, '');
}

export function problemDir(item) {
  const module = slugify(item.module) || 'other';
  const day = String(item.day ?? 0).padStart(3, '0');
  const cls = slugify(item.classTitle) || `class-${item.classId}`;
  const problem = `${item.problemId}-${slugify(item.slug || item.title) || 'problem'}`;
  return `${module}/day-${day}-${cls}/${problem}`;
}

export function normalizeCode(code) {
  const text = String(code || '').replace(/\r\n?/g, '\n');
  return text.endsWith('\n') ? text : `${text}\n`;
}

const cell = v => String(v ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const kindLabel = kind => (kind === 'homework' ? 'Additional problem' : 'Assignment');
const day = iso => (iso ? String(iso).slice(0, 10) : '');

// Scaler sends very_easy, easy, medium, hard, very_hard.
export function difficultyLabel(d) {
  const text = String(d ?? '').replace(/_/g, ' ').trim();
  return text ? text[0].toUpperCase() + text.slice(1) : '';
}

export function formatTime(iso, timeZone) {
  if (!iso) return '';
  return new Intl.DateTimeFormat('en-GB', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone, timeZoneName: 'short',
  }).format(new Date(iso));
}

// With more than one accepted submission, each one is also kept under submissions/ (oldest = 01).
export function acceptedFiles(item) {
  const list = item.accepted || [];
  if (list.length < 2 || item.mcq || item.project) return [];
  return list.map((s, i) => ({
    name: `submissions/${String(i + 1).padStart(2, '0')}-${day(s.acceptedAt) || 'unknown'}.${languageExt(s.language, item.judge)}`,
    content: normalizeCode(s.code),
    submission: s,
  }));
}

function submissionsSection(item) {
  const files = acceptedFiles(item);
  if (!files.length) return [];
  const latest = files.length - 1;
  return [
    `## Accepted submissions (${files.length})`,
    '',
    '| # | Accepted | Language | Runtime | Memory | Code |',
    '|---|---|---|---|---|---|',
    ...files.map((f, i) => {
      const s = f.submission;
      const label = i === latest ? `${f.name.split('/')[1]} (latest = Solution)` : f.name.split('/')[1];
      return `| ${i + 1} | ${cell(String(s.acceptedAt || '').replace('T', ' ').slice(0, 16))} | ${cell(s.language)} | ${cell(s.runtime)} | ${cell(s.memory)} | [${cell(label)}](${encodeURI(f.name)}) |`;
    }),
    '',
  ];
}

function fence(code, lang = '') {
  const text = String(code || '').replace(/\r\n?/g, '\n').replace(/\n+$/, '');
  const ticks = '`'.repeat(Math.max(3, ...(text.match(/`+/g) || []).map(s => s.length + 1)));
  return `${ticks}${lang}\n${text}\n${ticks}`;
}

// Scaler's reference solutions (from an opened Complete Solution), one file per language.
export function referenceFiles(item) {
  const used = new Set();
  return (item.hints || []).flatMap(h => h.solutions || []).map(s => {
    const base = slugify(String(s.language).replace(/\+\+/g, 'pp').replace(/#/g, 'sharp')) || 'solution';
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base}-${n}`;
    used.add(name);
    return { name: `reference/${name}.${languageExt(s.language, item.judge)}`, content: normalizeCode(s.code), language: s.language };
  });
}

function hintsSection(item) {
  const hints = item.hints || [];
  if (!hints.length) return [];
  const refs = referenceFiles(item);
  return [
    '## Hints',
    '',
    ...hints.flatMap(h => [
      `### ${h.title}`,
      '',
      h.markdown ? h.markdown.trim() : '',
      '',
      ...(h.solutions?.length ? [
        `**Reference solutions:** ${refs.map(r => `[${cell(r.language)}](${encodeURI(r.name)})`).join(' · ')}`,
        '',
        fence(refs[0].content, languageExt(refs[0].language, item.judge)),
        '',
      ] : []),
    ]),
  ];
}

// Task-list checkboxes: GitHub shows the chosen option(s) ticked.
function answerSection(item) {
  const m = item.mcq;
  if (!m) return [];
  const chosen = new Set(m.chosen);
  const options = m.options.length ? m.options : m.chosen;
  return [
    m.chosen.length > 1 ? '## Your answers' : '## Your answer',
    '',
    ...options.map(o => `- [${chosen.has(o) ? 'x' : ' '}] ${String(o).replace(/\n+/g, ' ')}`),
    '',
  ];
}

function projectSection(item) {
  const p = item.project;
  if (!p) return [];
  const commit = p.commit ? `\`${p.commit.slice(0, 7)}\`${p.message ? ` — ${p.message}` : ''}` : '';
  return [
    '## Your project',
    '',
    p.repoUrl ? `Repository: ${p.repoUrl}` : 'Repository: not available',
    ...(commit ? ['', `Accepted commit: ${commit}`] : []),
    '',
    '_The code lives in your project repository on Scaler; it is not copied here._',
    '',
  ];
}

export function problemReadme(item) {
  const rows = [
    ['Module', item.module],
    ['Class', item.day != null ? `Day ${item.day} · ${item.classTitle}` : item.classTitle],
    ['Type', kindLabel(item.kind)],
    ['Topic', item.topic],
    ['Difficulty', difficultyLabel(item.difficulty)],
    ['Language', item.language],
    ['Runtime', [item.runtime, item.memory].filter(Boolean).join(' · ')],
    ['Score', item.score != null ? `${item.score}${item.maxScore != null ? ` / ${item.maxScore}` : ''}` : ''],
    ['Accepted', day(item.acceptedAt)],
    ['Attempts', item.attempts ? `${item.attempts} (${item.acceptedCount ?? 1} accepted)` : ''],
  ].filter(([, v]) => v !== '' && v != null);
  return [
    `# ${item.title}`,
    '',
    `[Open on Scaler](${item.url})`,
    '',
    '| | |',
    '|---|---|',
    ...rows.map(([k, v]) => `| ${k} | ${cell(v)} |`),
    '',
    ...submissionsSection(item),
    '## Problem',
    '',
    item.statement ? String(item.statement).replace(/\r\n?/g, '\n').trim() : '_Statement not available._',
    '',
    ...answerSection(item),
    ...projectSection(item),
    ...hintsSection(item),
  ].join('\n');
}

export function solutionFiles(item) {
  const dir = problemDir(item);
  if (item.mcq || item.project) return [{ path: `${dir}/README.md`, content: problemReadme(item) }];
  return [
    { path: `${dir}/Solution.${languageExt(item.language, item.judge)}`, content: normalizeCode(item.code) },
    ...acceptedFiles(item).map(f => ({ path: `${dir}/${f.name}`, content: f.content })),
    ...referenceFiles(item).map(f => ({ path: `${dir}/${f.name}`, content: f.content })),
    { path: `${dir}/README.md`, content: problemReadme(item) },
  ];
}

export function indexEntry(item) {
  return {
    key: item.key,
    dir: problemDir(item),
    title: item.title,
    module: item.module,
    day: item.day,
    classTitle: item.classTitle,
    kind: item.kind,
    topic: item.topic,
    difficulty: item.difficulty,
    language: item.language,
    acceptedAt: item.acceptedAt,
    acceptedCount: item.acceptedCount ?? 1,
  };
}

function countBy(list, key) {
  const out = {};
  for (const e of list) {
    const k = e[key] || 'unknown';
    out[k] = (out[k] || 0) + 1;
  }
  return Object.entries(out).sort((a, b) => b[1] - a[1]);
}

export function rootReadme(index, projectUrl) {
  const entries = Object.values(index).sort((a, b) =>
    String(a.module).localeCompare(String(b.module)) || (a.day ?? 0) - (b.day ?? 0) || String(a.title).localeCompare(String(b.title)));
  const lines = [
    '# Scaler Academy solutions',
    '',
    `Accepted solutions synced by ${projectUrl ? `[GreenTick for Scaler](${projectUrl})` : 'GreenTick for Scaler'}. **${entries.length} problems.**`,
    '',
    `Topics: ${countBy(entries, 'topic').map(([k, n]) => `${k} ${n}`).join(' · ')}  `,
    `Difficulty: ${countBy(entries.map(e => ({ d: difficultyLabel(e.difficulty) })), 'd').map(([k, n]) => `${k} ${n}`).join(' · ')}  `,
    `Languages: ${countBy(entries, 'language').map(([k, n]) => `${k} ${n}`).join(' · ')}`,
    '',
  ];
  entries.forEach((e, i) => {
    if (i === 0 || entries[i - 1].module !== e.module) {
      lines.push(`## ${e.module || 'Other'}`, '', '| Day | Class | Problem | Topic | Difficulty | Type | Language |', '|---|---|---|---|---|---|---|');
    }
    lines.push(`| ${cell(e.day)} | ${cell(e.classTitle)} | [${cell(e.title)}](${encodeURI(e.dir)}/)${e.acceptedCount > 1 ? ` (${e.acceptedCount}×)` : ''} | ${cell(e.topic)} | ${cell(difficultyLabel(e.difficulty))} | ${kindLabel(e.kind)} | ${cell(e.language)} |`);
    if (i === entries.length - 1 || entries[i + 1].module !== e.module) lines.push('');
  });
  return lines.join('\n');
}

// Subject line + body with topic, difficulty, when it was accepted on Scaler and when it was synced.
export function commitMessage(items, { updated = new Set(), now = new Date().toISOString(), timeZone } = {}) {
  const at = iso => formatTime(iso, timeZone);
  const tags = i => [i.topic, difficultyLabel(i.difficulty)].filter(Boolean).join(', ');
  if (items.length === 1) {
    const i = items[0];
    const verb = updated.has(i.key) ? 'Update' : 'Add';
    return [
      `${verb} ${i.title}${tags(i) ? ` (${tags(i)})` : ''}`,
      '',
      ...[
        ['Topic', i.topic],
        ['Difficulty', difficultyLabel(i.difficulty)],
        ['Class', [i.day != null ? `Day ${i.day} · ${i.classTitle}` : i.classTitle, i.module].filter(Boolean).join(' — ')],
        ['Type', kindLabel(i.kind)],
        ['Language', [i.language, i.runtime, i.memory].filter(Boolean).join(' · ')],
        ['Accepted on Scaler', at(i.acceptedAt)],
        ['Synced', at(now)],
        ['Problem', i.url],
      ].filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`),
    ].join('\n');
  }
  return [
    `Sync ${items.length} accepted solutions`,
    '',
    ...items.map(i => `- ${i.title}${tags(i) ? ` · ${tags(i)}` : ''}${i.acceptedAt ? ` · accepted ${at(i.acceptedAt)}` : ''}`),
    '',
    `Synced: ${at(now)}`,
  ].join('\n');
}
