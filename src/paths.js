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

export function problemReadme(item) {
  const rows = [
    ['Module', item.module],
    ['Class', item.day != null ? `Day ${item.day} · ${item.classTitle}` : item.classTitle],
    ['Type', kindLabel(item.kind)],
    ['Topic', item.topic],
    ['Difficulty', item.difficulty],
    ['Language', item.language],
    ['Runtime', [item.runtime, item.memory].filter(Boolean).join(' · ')],
    ['Score', item.score != null ? `${item.score}${item.maxScore != null ? ` / ${item.maxScore}` : ''}` : ''],
    ['Accepted', day(item.acceptedAt)],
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
    '## Problem',
    '',
    item.statement ? String(item.statement).replace(/\r\n?/g, '\n').trim() : '_Statement not available._',
    '',
  ].join('\n');
}

export function solutionFiles(item) {
  const dir = problemDir(item);
  return [
    { path: `${dir}/Solution.${languageExt(item.language, item.judge)}`, content: normalizeCode(item.code) },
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
    `Accepted solutions synced by ${projectUrl ? `[ScalerHub](${projectUrl})` : 'ScalerHub'}. **${entries.length} problems.**`,
    '',
    `Difficulty: ${countBy(entries, 'difficulty').map(([k, n]) => `${k} ${n}`).join(' · ')}  `,
    `Languages: ${countBy(entries, 'language').map(([k, n]) => `${k} ${n}`).join(' · ')}`,
    '',
  ];
  entries.forEach((e, i) => {
    if (i === 0 || entries[i - 1].module !== e.module) {
      lines.push(`## ${e.module || 'Other'}`, '', '| Day | Class | Problem | Type | Difficulty | Language |', '|---|---|---|---|---|---|');
    }
    lines.push(`| ${cell(e.day)} | ${cell(e.classTitle)} | [${cell(e.title)}](${encodeURI(e.dir)}/) | ${kindLabel(e.kind)} | ${cell(e.difficulty)} | ${cell(e.language)} |`);
    if (i === entries.length - 1 || entries[i + 1].module !== e.module) lines.push('');
  });
  return lines.join('\n');
}

export function commitMessage(items) {
  if (items.length === 1) {
    const i = items[0];
    return `Accepted: ${i.title} (${[i.language, i.runtime].filter(Boolean).join(', ')})`;
  }
  return `Sync ${items.length} accepted solutions`;
}
