#!/usr/bin/env node
// Scans the working tree and all of git history for things that look like secrets.
// Complements gitleaks; prints locations only, never the matched value.
import { execFileSync } from 'node:child_process';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const rules = [
  ['x402 API key', /x402_[A-Za-z0-9_-]{16,}/],
  ['PEM private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['generic token', /\b(?:ghp_|gho_|github_pat_|sk-|npm_|rnd_|xox[bp]-)[A-Za-z0-9_-]{20,}/],
  ['env secret with a value', /^\+?\s*[A-Z0-9_]*(?:PRIVATE_KEY(?:_2)?|API_KEY|QUOTA_SALT|SECRET|TOKEN)\s*=\s*[^\s<$'"`{]\S{7,}/],
  ['hardcoded 32-byte key', /(?:private_?key|secret|pk)\w*['"]?\s*[:=]\s*['"`]0x[0-9a-fA-F]{64}['"`]/i],
];
const skip = /^(package-lock\.json|scripts\/secret-scan\.mjs)$/;
const findings = [];

function scan(where, text) {
  text.split('\n').forEach((line, i) => {
    for (const [name, re] of rules) if (re.test(line)) findings.push(`${where}:${i + 1}  ${name}`);
  });
}

const tracked = git('ls-files', '-co', '--exclude-standard').split('\n').filter((f) => f && !skip.test(f));
const { readFileSync, existsSync } = await import('node:fs');
for (const f of tracked) if (existsSync(f)) scan(f, readFileSync(f, 'utf8'));
for (const f of git('ls-files').split('\n'))
  if (/(^|\/)\.env(?!\.example$)|\.key$|(^|\/)\.self\//.test(f)) findings.push(`${f}  forbidden file is tracked`);

let commits = [];
try { commits = git('rev-list', '--all').split('\n').filter(Boolean); } catch { /* no commits yet */ }
for (const c of commits) {
  const diff = git('show', '--format=', '--unified=0', c, '--', '.', ':!package-lock.json', ':!scripts/secret-scan.mjs');
  scan(`commit ${c.slice(0, 8)} diff`, diff.split('\n').filter((l) => l.startsWith('+')).join('\n'));
}

if (findings.length) {
  console.error(`secret-scan: ${findings.length} finding(s)\n` + findings.join('\n'));
  process.exit(1);
}
console.log(`secret-scan: clean (${tracked.length} files, ${commits.length} commits)`);
