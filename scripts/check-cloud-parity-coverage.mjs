// Q5 of plan 0258: every Renku Cloud parity case has a test.
//
// Reads the case ids (A1 … M3) from the case-list tables of
// docs/architecture/renku-cloud-parity.md and looks for proof of each one:
//   - a test named with the id first, `it('<ID>: …')` or `test('<ID>: …')`
//     (also `it.each(…)('<ID>: …')`), in packages/*/{src,tests,e2e} and in the
//     studio-skills repository's own test files;
//   - an agent eval under studio-skills scripts/cloud-evals/ whose front matter
//     lists the id, `cases: [B1, C3]` (a plan's own case, `0272:A5`, proves no
//     parity case);
//   - a real-account release check in docs/operations/cloud-release-checks.md
//     with a `Cases: F6, G1` line.
// A case whose Suites cell in the document's per-case test table is "None"
// needs no test (J6, offline work, is the local edition's own suites).
//
// The studio-skills repository is RENKU_SKILLS_REPOSITORY, or ../studio-skills
// beside this repository. Exits 1 and lists every case with no test, and every
// id an eval or release check names that the document does not list.
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse as parseYaml } from 'yaml';

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const parityDocumentPath = 'docs/architecture/renku-cloud-parity.md';
const releaseChecksPath = 'docs/operations/cloud-release-checks.md';
const caseListHeading = '## The complete case list';
const caseTestsHeading = '## How every case is tested';
const testFilePattern = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
const caseIdPattern = /^[A-Z]\d{1,2}$/;
// `0272:A5` is case A5 of plan 0272's own case matrix, not a parity case.
const planCaseIdPattern = /^\d{4}:[A-Z]\d{1,2}$/;
// `it(` or `test(`, optionally `.each<…>(table)`, then the title's opening quote and `<ID>:`.
const testTitlePattern = /\b(?:it|test)(?:\.each\s*(?:<[^>]*>)?\s*\([^;]{0,4000}?\)\s*)?\(\s*['"`]([A-Z]\d{1,2}):/g;
const releaseCasesLinePattern = /^\s*(?:[-*]\s+)?(?:\*\*)?Cases(?:\*\*)?:(?:\*\*)?\s*(.+)$/i;

const issues = [];
const parityDocument = await fs.readFile(path.join(repoRoot, parityDocumentPath), 'utf8');
const caseIds = readCaseIds(parityDocument);
const suitesByCase = readSuitesByCase(parityDocument);
const skillsRepository = await readSkillsRepository();

const proofs = new Map(caseIds.map((id) => [id, []]));
await collectTestProofs(repoRoot, await studioTestFolders(), 'studio');
await collectTestProofs(skillsRepository, [skillsRepository], 'studio-skills');
await collectEvalProofs(path.join(skillsRepository, 'scripts', 'cloud-evals'));
await collectReleaseCheckProofs(path.join(repoRoot, releaseChecksPath));

const missing = caseIds.filter((id) => proofs.get(id).length === 0 && suitesByCase.get(id) !== 'None');
const proven = caseIds.length - missing.length;

for (const issue of issues) {
  console.error(`- ${issue}`);
}
if (missing.length > 0) {
  console.error(`Cloud parity coverage: ${proven} of ${caseIds.length} cases have a test. These have none:`);
  for (const id of missing) {
    console.error(`  ${id.padEnd(4)} ${suitesByCase.get(id) ?? 'no row in the per-case test table'}`);
  }
}
if (issues.length > 0 || missing.length > 0) {
  process.exitCode = 1;
} else {
  console.log(`Cloud parity coverage: all ${caseIds.length} cases have a test.`);
}

/** The ids in the case-list tables, in document order. */
function readCaseIds(document) {
  const ids = tableRows(section(document, caseListHeading)).map((cells) => cells[0]).filter((cell) => caseIdPattern.test(cell));
  if (ids.length === 0) {
    throw new Error(`CLOUD_PARITY_CASES_MISSING No case ids found under "${caseListHeading}" in ${parityDocumentPath}.`);
  }
  return ids;
}

/** Each case's Suites cell from the per-case test table. */
function readSuitesByCase(document) {
  const rows = tableRows(section(document, caseTestsHeading));
  const header = rows.find((cells) => cells[0] === 'Case');
  const suitesColumn = header?.indexOf('Suites') ?? -1;
  if (suitesColumn < 0) {
    throw new Error(`CLOUD_PARITY_SUITES_MISSING No "Case … Suites" table under "${caseTestsHeading}" in ${parityDocumentPath}.`);
  }
  return new Map(rows.filter((cells) => caseIdPattern.test(cells[0])).map((cells) => [cells[0], cells[suitesColumn]]));
}

function section(document, heading) {
  const start = document.indexOf(`\n${heading}\n`);
  if (start < 0) {
    throw new Error(`CLOUD_PARITY_SECTION_MISSING ${parityDocumentPath} has no "${heading}" section.`);
  }
  const body = document.slice(start + heading.length + 2);
  const end = body.search(/^## /m);
  return end < 0 ? body : body.slice(0, end);
}

/** Markdown table rows as trimmed cells; `\|` inside a cell is not a separator. */
function tableRows(markdown) {
  return markdown.split('\n')
    .filter((line) => line.startsWith('|'))
    .map((line) => line.split(/(?<!\\)\|/).slice(1, -1).map((cell) => cell.trim()));
}

async function readSkillsRepository() {
  const repository = path.resolve(process.env.RENKU_SKILLS_REPOSITORY ?? path.join(repoRoot, '..', 'studio-skills'));
  try {
    await fs.access(path.join(repository, 'skills'));
  } catch {
    throw new Error(`CLOUD_PARITY_SKILLS_REPOSITORY_MISSING No studio-skills repository at ${repository}. Set RENKU_SKILLS_REPOSITORY to its path.`);
  }
  return repository;
}

async function studioTestFolders() {
  const packages = await fs.readdir(path.join(repoRoot, 'packages'), { withFileTypes: true });
  return packages.filter((entry) => entry.isDirectory())
    .flatMap((entry) => ['src', 'tests', 'e2e'].map((folder) => path.join(repoRoot, 'packages', entry.name, folder)));
}

async function collectTestProofs(root, folders, repository) {
  for (const folder of folders) {
    for (const file of await listFiles(folder)) {
      if (!testFilePattern.test(file)) continue;
      const text = await fs.readFile(file, 'utf8');
      for (const match of text.matchAll(testTitlePattern)) {
        addProof(match[1], `${repository}:${path.relative(root, file)}`, false);
      }
    }
  }
}

async function collectEvalProofs(folder) {
  for (const file of await listFiles(folder)) {
    const frontMatter = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(await fs.readFile(file, 'utf8'))?.[1];
    if (frontMatter === undefined) continue;
    const where = `studio-skills:${path.relative(path.dirname(path.dirname(folder)), file)}`;
    let cases;
    try {
      cases = parseYaml(frontMatter)?.cases;
    } catch (error) {
      issues.push(`${where}: front matter is not valid YAML (${error.message.split('\n')[0]}).`);
      continue;
    }
    if (cases === undefined) continue;
    if (!Array.isArray(cases) || !cases.every((id) => typeof id === 'string')) {
      issues.push(`${where}: front matter "cases" must be a list of case ids.`);
      continue;
    }
    for (const id of cases) {
      if (!planCaseIdPattern.test(id)) addProof(id, where, true);
    }
  }
}

async function collectReleaseCheckProofs(file) {
  const text = await fs.readFile(file, 'utf8').catch((error) => {
    if (error?.code === 'ENOENT') return '';
    throw error;
  });
  for (const line of text.split('\n')) {
    const ids = releaseCasesLinePattern.exec(line)?.[1].split(/[\s,]+/).filter(Boolean) ?? [];
    for (const id of ids) addProof(id, releaseChecksPath, true);
  }
}

/** A named proof counts only for a listed case; an eval or release check naming another id is reported. */
function addProof(id, where, reportUnknown) {
  const caseProofs = proofs.get(id);
  if (caseProofs) {
    caseProofs.push(where);
  } else if (reportUnknown) {
    issues.push(`${where} names ${id}, which is not a case in ${parityDocumentPath}.`);
  }
}

async function listFiles(folder) {
  let entries;
  try {
    entries = await fs.readdir(folder, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist') continue;
    const entryPath = path.join(folder, entry.name);
    if (entry.isDirectory()) files.push(...await listFiles(entryPath));
    else if (entry.isFile()) files.push(entryPath);
  }
  return files;
}
