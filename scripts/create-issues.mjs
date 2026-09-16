// Creates labels, milestones and issues on the current repo from scripts/issues.json.
// Idempotent: skips anything whose name/title already exists. Safe to re-run.
// Usage: node scripts/create-issues.mjs [--dry]
import { execFileSync } from 'node:child_process';
import console from 'node:console';
import { readFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';

const DRY = process.argv.includes('--dry');
const spec = JSON.parse(readFileSync(new URL('./issues.json', import.meta.url), 'utf8'));

const gh = (args, input) => execFileSync('gh', args, { encoding: 'utf8', input, stdio: ['pipe', 'pipe', 'inherit'] });
const run = (args, input) => (DRY ? console.log('  gh', args.join(' ')) : gh(args, input));

const repo = gh(['repo', 'view', '--json', 'nameWithOwner', '--jq', '.nameWithOwner']).trim();
console.log(`repo: ${repo}${DRY ? ' (dry run)' : ''}`);

// --- labels
const existingLabels = new Set(gh(['label', 'list', '--limit', '200', '--json', 'name', '--jq', '.[].name']).split('\n').filter(Boolean));
for (const l of spec.labels) {
  if (existingLabels.has(l.name)) continue;
  console.log(`label: ${l.name}`);
  run(['label', 'create', l.name, '--color', l.color, '--description', l.description]);
}

// --- milestones (gh has no milestone subcommand; use the API)
const existingMs = JSON.parse(gh(['api', `repos/${repo}/milestones?state=all&per_page=100`]));
const msTitles = new Set(existingMs.map((m) => m.title));
for (const m of spec.milestones) {
  if (msTitles.has(m.title)) continue;
  console.log(`milestone: ${m.title}`);
  run(['api', `repos/${repo}/milestones`, '-f', `title=${m.title}`, '-f', `description=${m.description}`]);
}

// --- issues (in file order so issue numbers follow the roadmap)
const existingIssues = new Set(gh(['issue', 'list', '--state', 'all', '--limit', '500', '--json', 'title', '--jq', '.[].title']).split('\n').filter(Boolean));
let created = 0;
for (const i of spec.issues) {
  if (existingIssues.has(i.title)) continue;
  console.log(`issue: ${i.title}`);
  run(['issue', 'create', '--title', i.title, '--milestone', i.milestone, '--label', i.labels.join(','), '--body-file', '-'], i.body);
  created++;
}
console.log(`done. ${created} issue(s) created, ${spec.issues.length - created} already existed.`);
