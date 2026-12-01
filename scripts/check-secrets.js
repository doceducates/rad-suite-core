#!/usr/bin/env node
/**
 * Zero-Leak Secret & Infrastructure Guard
 * Usage:
 *   node scripts/check-secrets.js           # Scan all tracked files
 *   node scripts/check-secrets.js --staged  # Scan staged files (pre-commit)
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const stagedOnly = process.argv.includes('--staged');
const repoRoot = execFileSync('git', ['rev-parse', '--show-toplevel'], { encoding: 'utf8' }).trim();

function getFiles() {
  const args = stagedOnly
    ? ['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']
    : ['ls-files', '-z'];
  const out = execFileSync('git', args, { cwd: repoRoot, encoding: 'utf8' });
  return out.split('\0').filter(Boolean);
}

const FORBIDDEN_FILE_PATTERNS = [
  { re: /(^|\/)\.env(\.|$)/i, allow: /(^|\/)\.env\.example$/i, label: 'Environment file (.env*)' },
  { re: /\.(pem|key|p12|pfx|crt)$/i, label: 'Private key or certificate file' },
  { re: /\.(db|sqlite|sqlite3)(-wal|-shm)?$/i, label: 'Database file' },
  { re: /(^|\/)(client_secret.*\.json|.*credentials.*\.json|token\.json|radsuite-ai-settings\.json)$/i, label: 'Credential JSON file' },
];

const CONTENT_PATTERNS = [
  { name: 'Google API Key', re: /\bAIza[0-9A-Za-z\-_]{35}\b/g },
  { name: 'OpenAI / OpenRouter API Key', re: /\bsk-(?:proj-|live-|or-v1-)?[A-Za-z0-9\-_]{20,}\b/g },
  { name: 'GitHub PAT', re: /\b(?:ghp_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g },
  { name: 'AWS Access Key', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: 'Slack Token', re: /\bxox[baprs]-[0-9A-Za-z\-]{10,}\b/g },
  { name: 'Private Key Block', re: /-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----/g },
  { name: 'Exposed VPS IP', re: /\b178\.238\.231\.54\b/g },
  { name: 'Exposed Hospital LAN IP', re: /\b192\.168\.0\.151\b/g },
  {
    name: 'Hardcoded DB Password',
    re: /\b(?:postgres(?:ql)?|mysql|mongodb(?:\+srv)?):\/\/[^:\s"']+:(?!postgres@|password@|pass@|<|YOUR_|CHANGE_)[^\s@"']+@/gi,
  },
];

const SELF_PATH = 'scripts/check-secrets.js';
const TEST_FILE_RE = /(?:__tests__|\.test\.|\.spec\.|tests\/)/i;
const TEST_MOCK_VALUE_RE = /(testkey|[-_]test[-_]|mock|example|placeholder|dummy|sample|fake)/i;

const findings = [];

for (const relPath of getFiles()) {
  const norm = relPath.replace(/\\/g, '/');
  if (norm === SELF_PATH) continue;

  for (const rule of FORBIDDEN_FILE_PATTERNS) {
    if (rule.re.test(norm) && !(rule.allow && rule.allow.test(norm))) {
      findings.push({ file: norm, line: 0, rule: rule.label, match: norm });
    }
  }

  const absPath = path.join(repoRoot, norm);
  if (!fs.existsSync(absPath) || fs.statSync(absPath).isDirectory()) continue;
  const buf = fs.readFileSync(absPath);
  if (buf.includes(0)) continue; // skip binary files

  const lines = buf.toString('utf8').split(/\r?\n/);
  lines.forEach((lineText, idx) => {
    if (lineText.includes('leak-check-ignore')) return;
    for (const pat of CONTENT_PATTERNS) {
      pat.re.lastIndex = 0;
      const m = lineText.match(pat.re);
      if (!m) continue;
      if (TEST_FILE_RE.test(norm) && m.every((val) => TEST_MOCK_VALUE_RE.test(val))) continue;
      findings.push({
        file: norm,
        line: idx + 1,
        rule: pat.name,
        match: m[0].slice(0, 18) + (m[0].length > 18 ? '...' : ''),
      });
    }
  });
}

if (findings.length > 0) {
  console.error('\n[SECRET-CHECK FAILED] Potential sensitive data detected:\n');
  for (const f of findings) {
    const loc = f.line > 0 ? `${f.file}:${f.line}` : f.file;
    console.error(`  - ${loc} [${f.rule}] (${f.match})`);
  }
  console.error('\nMove secrets to .env (untracked) or use placeholders before committing.\n');
  process.exit(1);
}

console.log(`[secret-check] OK (${stagedOnly ? 'staged files' : 'tracked repository'} clean)`);
