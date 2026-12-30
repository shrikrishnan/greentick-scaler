import assert from 'node:assert/strict';
import { test } from 'node:test';
import { commitMessage, difficultyLabel, languageExt, normalizeCode, problemDir, problemReadme, rootReadme, slugify, solutionFiles, indexEntry } from '../src/paths.js';

const item = {
  key: '204589-72',
  testId: 204589,
  problemId: 72,
  classId: 27616,
  kind: 'assignment',
  module: 'Introduction to Programming (Beginner) 1',
  classTitle: 'Beginner : Loops 2',
  day: 8,
  title: 'Palindrome Integer',
  slug: 'palindrome-integer',
  topic: 'Math',
  difficulty: 'easy',
  judge: 'code',
  maxScore: 200,
  statement: '**Problem Description**<br /> Check | palindrome',
  language: 'Java 8 (array support)',
  code: 'public class Solution {\r\n}',
  acceptedAt: '2022-06-02T00:14:39.000Z',
  runtime: '519 ms',
  memory: '54516 KB',
  score: 200,
  url: 'https://www.scaler.com/academy/mentee-dashboard/class/27616/assignment/problems/72',
};

test('languageExt maps Scaler language names', () => {
  assert.equal(languageExt('Java 8 (array support)'), 'java');
  assert.equal(languageExt('JavaScript (ES6)'), 'js');
  assert.equal(languageExt('C++17 (gcc-9.2)'), 'cpp');
  assert.equal(languageExt('C (gcc-14)'), 'c');
  assert.equal(languageExt('C# (.NET 8)'), 'cs');
  assert.equal(languageExt('Objective-C (clang 3.3)'), 'm');
  assert.equal(languageExt('Python 3 (python-3.8)'), 'py');
  assert.equal(languageExt('GO (1.17.4)'), 'go');
  assert.equal(languageExt('Kotlin (openjdk8)'), 'kt');
  assert.equal(languageExt('Scala (scala-2.11.4)'), 'scala');
  assert.equal(languageExt('MySQL 8', 'sql'), 'sql');
  assert.equal(languageExt('Brainfuck'), 'txt');
});

test('slugify keeps paths safe', () => {
  assert.equal(slugify("SpongeBob's Interview"), 'spongebob-s-interview');
  assert.equal(slugify('Beginner : Loops 2'), 'beginner-loops-2');
  assert.equal(slugify('../../etc'), 'etc');
  assert.equal(slugify(''), '');
});

test('problemDir groups by module and day', () => {
  assert.equal(problemDir(item), 'introduction-to-programming-beginner-1/day-008-beginner-loops-2/72-palindrome-integer');
});

test('normalizeCode uses LF and a final newline', () => {
  assert.equal(normalizeCode('a\r\nb'), 'a\nb\n');
});

test('solutionFiles writes code and README', () => {
  const files = solutionFiles(item);
  assert.deepEqual(files.map(f => f.path.split('/').pop()), ['Solution.java', 'README.md']);
  assert.equal(files[0].content, 'public class Solution {\n}\n');
});

test('problemReadme escapes table cells', () => {
  const md = problemReadme({ ...item, classTitle: 'A | B' });
  assert.match(md, /Day 8 · A \\\| B/);
  assert.match(md, /\| Runtime \| 519 ms · 54516 KB \|/);
});

test('rootReadme lists entries per module', () => {
  const index = { a: indexEntry(item), b: indexEntry({ ...item, key: '1-2', module: 'DSA', problemId: 2, day: 40, title: 'Two', kind: 'homework' }) };
  const md = rootReadme(index, 'https://example.com/greentick-scaler');
  assert.match(md, /\[GreenTick for Scaler\]\(https:\/\/example\.com\/greentick-scaler\)/);
  assert.match(rootReadme(index), /synced by GreenTick for Scaler\./);
  assert.match(md, /\*\*2 problems\.\*\*/);
  assert.match(md, /## DSA/);
  assert.match(md, /Additional problem/);
  assert.ok(md.indexOf('## DSA') < md.indexOf('## Introduction'));
});

test('several accepted submissions are all kept and listed', () => {
  const multi = {
    ...item,
    attempts: 6,
    acceptedCount: 2,
    accepted: [
      { id: 1, language: 'Java 8 (array support)', code: 'old', acceptedAt: '2022-06-02T00:08:00.000Z', runtime: '520 ms', memory: '1 KB' },
      { id: 2, language: 'Python 3 (python-3.8)', code: 'new', acceptedAt: '2022-06-02T00:14:39.000Z', runtime: '519 ms', memory: '2 KB' },
    ],
  };
  const paths = solutionFiles(multi).map(f => f.path.split('72-palindrome-integer/')[1]);
  assert.deepEqual(paths, ['Solution.java', 'submissions/01-2022-06-02.java', 'submissions/02-2022-06-02.py', 'README.md']);
  const md = problemReadme(multi);
  assert.match(md, /## Accepted submissions \(2\)/);
  assert.match(md, /\[02-2022-06-02\.py \(latest = Solution\)\]\(submissions\/02-2022-06-02\.py\)/);
  assert.match(md, /\| Attempts \| 6 \(2 accepted\) \|/);
  assert.equal(solutionFiles(item).length, 2);
  assert.match(rootReadme({ a: indexEntry(multi) }), /\(2×\)/);
});

test('opened hints and the reference solution go into the README', () => {
  const md = problemReadme({
    ...item,
    hints: [
      { title: 'Hint 1', markdown: 'Think about **binary search**.', solution: null },
      { title: 'Complete Solution', markdown: '', solutions: [
        { language: 'Java Array', code: 'class A { String s = "```"; }' },
        { language: 'C++', code: 'int main() {}' },
        { language: 'Python 3', code: 'print(1)' },
      ] },
    ],
  });
  assert.match(md, /## Hints\n\n### Hint 1\n\nThink about \*\*binary search\*\*\./);
  assert.match(md, /\*\*Reference solutions:\*\* \[Java Array\]\(reference\/java-array\.java\) · \[C\+\+\]\(reference\/cpp\.cpp\) · \[Python 3\]\(reference\/python-3\.py\)/);
  assert.match(md, /````java\nclass A/);
  const withRefs = { ...item, hints: [{ title: 'Complete Solution', markdown: '', solutions: [{ language: 'C++', code: 'x' }, { language: 'C# (.NET 8)', code: 'y' }] }] };
  assert.deepEqual(solutionFiles(withRefs).map(f => f.path.split('72-palindrome-integer/')[1]), ['Solution.java', 'reference/cpp.cpp', 'reference/csharp-net-8.cs', 'README.md']);
  assert.doesNotMatch(problemReadme(item), /## Hints/);
});

test('commitMessage', () => {
  const now = '2026-12-30T04:32:00.000Z';
  const one = commitMessage([item], { now, timeZone: 'UTC' });
  assert.equal(one.split('\n')[0], 'Add Palindrome Integer (Math, Easy)');
  assert.match(one, /\nTopic: Math\nDifficulty: Easy\n/);
  assert.match(one, /Class: Day 8 · Beginner : Loops 2 — Introduction to Programming \(Beginner\) 1/);
  assert.match(one, /Language: Java 8 \(array support\) · 519 ms · 54516 KB/);
  assert.match(one, /Accepted on Scaler: 2 Jun 2022, 00:14 UTC\nSynced: 30 Dec 2026, 04:32 UTC/);
  assert.match(commitMessage([item], { updated: new Set([item.key]), now, timeZone: 'UTC' }), /^Update Palindrome Integer/);
  const two = commitMessage([item, { ...item, title: 'Two', topic: 'Arrays', difficulty: 'very_hard' }], { now, timeZone: 'UTC' });
  assert.match(two, /^Sync 2 accepted solutions\n\n- Palindrome Integer · Math, Easy · accepted 2 Jun 2022, 00:14 UTC\n- Two · Arrays, Very hard/);
  assert.match(two, /\nSynced: 30 Dec 2026, 04:32 UTC$/);
});

test('MCQ answers and Maxwell projects get a README only', () => {
  const mcq = {
    ...item, judge: 'objective', language: 'Multiple choice', code: '601', runtime: null, memory: null, accepted: [],
    mcq: { options: ['201', '401', '601', '801'], chosen: ['601'], multiple: false },
  };
  assert.deepEqual(solutionFiles(mcq).map(f => f.path.split('/').pop()), ['README.md']);
  const md = problemReadme(mcq);
  assert.match(md, /## Your answer\n\n- \[ \] 201\n- \[ \] 401\n- \[x\] 601\n- \[ \] 801\n/);
  assert.match(md, /\| Language \| Multiple choice \|/);

  const project = {
    ...item, judge: 'maxwell', language: 'Project', code: 'x', runtime: null, memory: null, accepted: [],
    project: { repoUrl: 'https://gitea.scaler.com/me-org/threads', commit: 'fe3fd0b3f520a0f854d0fc17c4968459119ce480', message: 'Solution2' },
  };
  assert.deepEqual(solutionFiles(project).map(f => f.path.split('/').pop()), ['README.md']);
  const pmd = problemReadme(project);
  assert.match(pmd, /Repository: https:\/\/gitea\.scaler\.com\/me-org\/threads/);
  assert.match(pmd, /Accepted commit: `fe3fd0b` — Solution2/);
});

test('difficulty and topic are readable in the READMEs', () => {
  assert.equal(difficultyLabel('very_easy'), 'Very easy');
  assert.equal(difficultyLabel(''), '');
  assert.match(problemReadme(item), /\| Topic \| Math \|\n\| Difficulty \| Easy \|/);
  const md = rootReadme({ a: indexEntry(item) });
  assert.match(md, /Topics: Math 1/);
  assert.match(md, /\| Day \| Class \| Problem \| Topic \| Difficulty \| Type \| Language \|/);
  assert.match(md, /\| Math \| Easy \| Assignment \|/);
});
