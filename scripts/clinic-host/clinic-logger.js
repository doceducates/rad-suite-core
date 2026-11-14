/**
 * Clinic Edge Node Log Management Service (<250 lines)
 * Provides structured daily rolling logs, strict 2-3 days retention,
 * automatic truncation of runaway logs, and remote diagnostic query.
 */

const fs = require('fs');
const path = require('path');

const LOGS_DIR = path.resolve(__dirname, '..', 'Logs');
let consolePatched = false;

function ensureLogDir() {
  try {
    if (!fs.existsSync(LOGS_DIR)) fs.mkdirSync(LOGS_DIR, { recursive: true });
  } catch {}
}

function getLogPath(dateStr) {
  ensureLogDir();
  const d = dateStr || new Date().toISOString().slice(0, 10);
  return path.join(LOGS_DIR, `clinic-node-${d}.log`);
}

function formatLine(level, tag, message, meta) {
  const ts = new Date().toISOString();
  let metaStr = '';
  if (meta !== undefined && meta !== null) {
    try {
      metaStr = typeof meta === 'string' ? ` ${meta}` : ` ${JSON.stringify(meta)}`;
    } catch {
      metaStr = ' [Circular]';
    }
  }
  const cleanMsg = typeof message === 'string' ? message.replace(/[\r\n]+/g, ' ') : String(message);
  return `[${ts}] [${level}] [${tag}] ${cleanMsg}${metaStr}\n`;
}

function writeEntry(level, tag, message, meta) {
  try {
    const line = formatLine(level, tag, message, meta);
    fs.appendFileSync(getLogPath(), line, 'utf8');
  } catch {}
}

const info = (tag, msg, meta) => writeEntry('INFO', tag, msg, meta);
const warn = (tag, msg, meta) => writeEntry('WARN', tag, msg, meta);
const error = (tag, msg, meta) => writeEntry('ERROR', tag, msg, meta);
const debug = (tag, msg, meta) => writeEntry('DEBUG', tag, msg, meta);

function truncateLargeFile(filePath, keepBytes = 1048576) {
  try {
    const stat = fs.statSync(filePath);
    if (stat.size <= keepBytes) return;
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(keepBytes);
    fs.readSync(fd, buf, 0, keepBytes, stat.size - keepBytes);
    fs.closeSync(fd);
    const firstNewline = buf.indexOf(10);
    const content = (firstNewline >= 0 ? buf.slice(firstNewline + 1) : buf).toString('utf8');
    const header = `[${new Date().toISOString()}] [INFO] [LOGGER] [LOG_TRUNCATED] Pruned older lines to maintain ${Math.round(keepBytes / 1024 / 1024)}MB cap\n`;
    fs.writeFileSync(filePath, header + content, 'utf8');
  } catch {}
}

function pruneLogs(maxAgeDays = 3) {
  ensureLogDir();
  const res = { deletedFiles: [], truncatedFiles: [], totalFreedBytes: 0, remainingFiles: [] };
  try {
    const now = Date.now();
    const cutoff = now - (maxAgeDays * 24 * 3600 * 1000);
    const files = fs.readdirSync(LOGS_DIR);

    for (const f of files) {
      const full = path.join(LOGS_DIR, f);
      const stat = fs.statSync(full);
      const match = f.match(/^clinic-node-(\d{4}-\d{2}-\d{2})\.log$/);
      if (match) {
        const fileTime = new Date(match[1]).getTime();
        if (fileTime < cutoff || stat.mtimeMs < cutoff) {
          fs.unlinkSync(full);
          res.deletedFiles.push(f);
          res.totalFreedBytes += stat.size;
          continue;
        }
      }
      if (f.endsWith('.log') && stat.size > 5 * 1024 * 1024) {
        truncateLargeFile(full, 1048576);
        const newStat = fs.statSync(full);
        res.truncatedFiles.push(f);
        res.totalFreedBytes += Math.max(0, stat.size - newStat.size);
      }
      res.remainingFiles.push(f);
    }
  } catch (err) {
    res.error = err.message;
  }
  return res;
}

function tailFile(filePath, maxLines = 200, filterLevel = null) {
  try {
    if (!fs.existsSync(filePath)) return [];
    const stat = fs.statSync(filePath);
    const readSize = Math.min(stat.size, 512 * 1024);
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(readSize);
    fs.readSync(fd, buf, 0, readSize, stat.size - readSize);
    fs.closeSync(fd);

    const lines = buf.toString('utf8').split(/\r?\n/).filter(Boolean);
    const filtered = filterLevel
      ? lines.filter((l) => l.includes(`[${filterLevel.toUpperCase()}]`))
      : lines;
    return filtered.slice(-maxLines);
  } catch {
    return [];
  }
}

function getRecentLogs(opts = {}) {
  ensureLogDir();
  const lines = Number(opts.lines) || 200;
  const level = opts.level && opts.level !== 'ALL' ? opts.level : null;
  const svc = (opts.service || 'clinic-node').toLowerCase();
  const dateStr = opts.date || new Date().toISOString().slice(0, 10);

  let targetFile = getLogPath(dateStr);
  if (svc === 'agent') targetFile = path.join(LOGS_DIR, 'agent.err.log');
  else if (svc === 'watchdog') targetFile = path.join(LOGS_DIR, 'watchdog.err.log');
  else if (svc === 'orthanc') targetFile = path.join(LOGS_DIR, 'orthanc.err.log');

  const logLines = tailFile(targetFile, lines, level);
  return {
    file: path.basename(targetFile),
    count: logLines.length,
    lines: logLines,
    retentionPolicy: 'Strict 2-3 Days Daily Rolling Logs',
  };
}

function patchConsole(defaultTag = 'SUPERVISOR') {
  if (consolePatched) return;
  consolePatched = true;
  const origLog = console.log, origInfo = console.info, origWarn = console.warn, origErr = console.error;

  console.log = function (...args) {
    origLog.apply(console, args);
    writeEntry('INFO', defaultTag, args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : a)).join(' '));
  };
  console.info = function (...args) {
    origInfo.apply(console, args);
    writeEntry('INFO', defaultTag, args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : a)).join(' '));
  };
  console.warn = function (...args) {
    origWarn.apply(console, args);
    writeEntry('WARN', defaultTag, args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : a)).join(' '));
  };
  console.error = function (...args) {
    origErr.apply(console, args);
    writeEntry('ERROR', defaultTag, args.map((a) => (typeof a === 'object' ? JSON.stringify(a) : a)).join(' '));
  };
}

async function handleLogAdminAction(actionPayload, setLastCommandOutput, sendHeartbeat) {
  if (actionPayload === 'prune-logs') {
    const res = pruneLogs(3);
    const msg = `Pruned ${res.deletedFiles.length} expired logs, truncated ${res.truncatedFiles.length} files. Freed ${(res.totalFreedBytes / 1024 / 1024).toFixed(2)} MB. Remaining: ${res.remainingFiles.join(', ')}`;
    setLastCommandOutput({ command: 'prune-logs', stdout: msg, stderr: res.error || '', exitCode: 0, timestamp: new Date().toISOString() });
    await sendHeartbeat();
    return;
  }
  let opts = { lines: 150 };
  if (actionPayload.startsWith('get-logs:')) {
    try { opts = JSON.parse(actionPayload.slice('get-logs:'.length)); } catch {}
  }
  const result = getRecentLogs(opts);
  const outText = `=== CLINIC NODE LOGS [${result.file}] (${result.count} lines) ===\n` + result.lines.join('\n');
  setLastCommandOutput({ command: 'get-logs', stdout: outText.slice(0, 4000), stderr: '', exitCode: 0, timestamp: new Date().toISOString() });
  await sendHeartbeat();
}

module.exports = {
  info,
  warn,
  error,
  debug,
  pruneLogs,
  getRecentLogs,
  patchConsole,
  handleLogAdminAction,
  LOGS_DIR,
};
