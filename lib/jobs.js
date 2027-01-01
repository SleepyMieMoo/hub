// In-memory registry of long-running work (conversions, downloads, installs).
'use strict';
const crypto = require('crypto');
const { spawn } = require('child_process');

const jobs = new Map();
const KEEP_MS = 60 * 60 * 1000; // forget finished jobs after an hour

function create(kind, title) {
  const job = {
    id: crypto.randomBytes(8).toString('hex'),
    kind,
    title: title || kind,
    state: 'running', // running | done | error | cancelled
    progress: null, // 0..1, or null when unknown
    message: 'Starting…',
    outputs: [], // [{ path, name, size }]
    error: null,
    log: [], // last lines of tool output, for troubleshooting
    startedAt: Date.now(),
    endedAt: null,
    _cancel: null,
  };
  jobs.set(job.id, job);
  return job;
}

function get(id) { return jobs.get(id) || null; }

function view(job) {
  const { _cancel, ...pub } = job;
  return { ...pub, log: job.log.slice(-12) };
}

function note(job, line) {
  line = String(line).trim();
  if (!line) return;
  job.log.push(line.length > 400 ? line.slice(0, 400) + '…' : line);
  if (job.log.length > 60) job.log.splice(0, job.log.length - 60);
}

function settle(job, state, fields) {
  if (job.state !== 'running') return;
  Object.assign(job, fields, { state, endedAt: Date.now(), _cancel: null });
  if (state === 'done') job.progress = 1;
  setTimeout(() => jobs.delete(job.id), KEEP_MS).unref();
}

const done = (job, message) => settle(job, 'done', { message: message || 'Done' });
const fail = (job, error) => settle(job, 'error', { error: String((error && error.message) || error), message: 'Failed' });

function cancel(job) {
  if (job.state !== 'running') return false;
  const stop = job._cancel;
  settle(job, 'cancelled', { message: 'Cancelled' });
  try { if (stop) stop(); } catch { /* already gone */ }
  return true;
}

/** Kill a child process and everything it started. */
function killTree(child) {
  if (!child || child.exitCode !== null) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => {});
  } else {
    try { child.kill('SIGTERM'); } catch { /* ignore */ }
  }
}

/**
 * Run a program for a job. Lines from stdout/stderr go to onLine(line, stream).
 * Resolves with the exit code; rejects only if the program could not start.
 */
function run(job, file, args, { onLine, env, cwd } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(file, args, { windowsHide: true, cwd, env: env ? { ...process.env, ...env } : process.env });
    } catch (err) { reject(err); return; }
    job._cancel = () => killTree(child);
    const pump = (stream, name) => {
      let buf = '';
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        buf += chunk;
        const parts = buf.split(/\r\n|\n|\r/);
        buf = parts.pop();
        for (const line of parts) { try { onLine && onLine(line, name); } catch (e) { console.error(e); } }
      });
      stream.on('end', () => { if (buf) { try { onLine && onLine(buf, name); } catch (e) { console.error(e); } } });
    };
    pump(child.stdout, 'out');
    pump(child.stderr, 'err');
    child.on('error', reject);
    child.on('close', (code) => resolve(code));
  });
}

module.exports = { create, get, view, note, done, fail, cancel, run, killTree };
