// Documentation checks, run by `pnpm run check` (and therefore by CI):
//  1. the version in package.json has a heading in CHANGELOG.md;
//  2. SECURITY.md names the current minor line (for example 0.10.x) as supported;
//  3. the README "Status:" line names the version in package.json;
//  4. every relative link in the Markdown files points to a file that exists
//     inside this repository. A link that leaves it (../other-repo/...) is an
//     error: on GitHub each tool is its own repository, so use a full URL.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const problems: string[] = [];

const version = (JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as { version: string }).version;
const changelog = readFileSync(join(root, 'CHANGELOG.md'), 'utf8');
if (!new RegExp(`^## \\[?${version.replaceAll('.', '\\.')}\\]?(\\s|$)`, 'm').test(changelog)) {
  problems.push(`CHANGELOG.md has no heading for version ${version}`);
}
const minor = version.split('.').slice(0, 2).join('.') + '.x';
const security = readFileSync(join(root, 'SECURITY.md'), 'utf8');
if (!security.includes(minor)) problems.push(`SECURITY.md does not name the supported line ${minor}`);
const status = /Status:\**\s*(\d+\.\d+\.\d+)/.exec(readFileSync(join(root, 'README.md'), 'utf8'));
if (!status) problems.push('README.md has no "Status: <version>" line');
else if (status[1] !== version) problems.push(`README.md says Status: ${status[1]}, package.json says ${version}`);

function markdownFiles(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.')) continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...markdownFiles(path));
    else if (name.endsWith('.md')) out.push(path);
  }
  return out;
}

const LINK = /\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g;
for (const file of markdownFiles(root)) {
  const text = readFileSync(file, 'utf8')
    .replace(/^```[\s\S]*?^```/gm, '')
    .replace(/`[^`\n]*`/g, '');
  for (const match of text.matchAll(LINK)) {
    const target = match[1] ?? '';
    if (/^[a-z][a-z0-9+.-]*:/i.test(target) || target.startsWith('#') || target.startsWith('<')) continue;
    const path = decodeURIComponent(target.split('#')[0] ?? '');
    if (!path) continue;
    const resolved = resolve(dirname(file), path);
    const inside = relative(root, resolved);
    if (inside.startsWith('..') || inside.split(sep)[0] === '..') {
      problems.push(`${relative(root, file)}: link leaves the repository: ${target} (use a https://github.com/safetycatch/... URL)`);
      continue;
    }
    if (!existsSync(resolved)) problems.push(`${relative(root, file)}: broken link ${target}`);
  }
}

if (problems.length) {
  for (const p of problems) console.error(`check-docs: ${p}`);
  process.exit(1);
}
console.log(`check-docs: ok (version ${version}, SECURITY names ${minor}, README status matches, links resolve inside the repo)`);
