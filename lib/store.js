'use strict';

// Only the server talks to safe-store. Local development uses ignored files.
const fs = require('node:fs/promises');
const path = require('node:path');
const DATA_DIR = path.join(__dirname, '..', 'data');
const EVENT_TYPES = ['view', 'scan_start', 'scan_error', 'report_view', 'survey_view', 'survey_answer', 'offer_click', 'password_check'];
const PRIORITIES = ['recovery', 'removal', 'monitoring', 'other'];
const INTERESTS = [...PRIORITIES, 'both', 'unspecified'];
const REVIEW_STYLES = ['plan', 'together', 'assisted', 'unspecified'];
const OFFER_ENTRIES = ['primary', 'followup', 'recovery', 'removal', 'both'];
const CONSENT_TEXT = 'v4: Join the Watchful Plus waitlist. Email me about access. Use optional answers to improve Plus.';
const REVIEW_CONSENT = 'v5: Email me about a personal Watchful Plus review. Use my answers to tailor the review and improve Plus.';
const REPORT_LIFETIME = 30 * 86400000;

// IDs are strings. A Meta ad ID may exceed Number.MAX_SAFE_INTEGER.
// Never persist the query string, click identifier, or arbitrary event detail.
const tag = v => typeof v === 'string' && /^[a-zA-Z0-9_.-]{1,60}$/.test(v) ? v : null;
const id = v => typeof v === 'string' && /^\d{1,30}$/.test(v) ? v : null;
function attribution(input) {
  return {
    source: tag(input.source) || 'direct', campaign: tag(input.campaign), creative: tag(input.creative),
    ad_id: id(input.ad_id), adset_id: id(input.adset_id), campaign_id: id(input.campaign_id),
    publisher: tag(input.publisher), placement: tag(input.placement),
  };
}

function remote() {
  const { SUPABASE_URL: url, SUPABASE_KEY: key, SAFE_STORE_SECRET: secret } = process.env;
  if (url && key && secret) return { url: url.replace(/\/$/, ''), key, secret };
  if (process.env.VERCEL || url || key || secret) throw new Error('Store configuration incomplete');
  return null;
}

async function remoteWrite(db, body) {
  const res = await fetch(`${db.url}/functions/v1/safe-store`, {
    method: 'POST',
    headers: { authorization: `Bearer ${db.key}`, 'x-safe-store-secret': db.secret, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`${body.kind} returned ${res.status}`);
}

let writes = Promise.resolve();
function localWrite(fn) {
  const next = writes.then(async () => {
    await fs.mkdir(DATA_DIR, { recursive: true, mode: 0o700 });
    return fn();
  });
  writes = next.catch(() => {});
  return next;
}

const file = name => path.join(DATA_DIR, name + '.jsonl');
async function readRows(name) {
  try {
    const contents = await fs.readFile(file(name), 'utf8');
    return contents.split('\n').filter(Boolean).map(line => JSON.parse(line));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
}
const append = (name, row) => fs.appendFile(file(name), JSON.stringify(row) + '\n', { mode: 0o600 });
async function removeRows(name, shouldRemove) {
  const rows = await readRows(name);
  const kept = rows.filter(row => !shouldRemove(row));
  if (rows.length === kept.length) return;
  const tmp = file(name) + '.tmp';
  await fs.writeFile(tmp, kept.map(row => JSON.stringify(row) + '\n').join(''), { mode: 0o600 });
  await fs.rename(tmp, file(name));
}
function expireLocalReports() {
  const cutoff = Date.now() - REPORT_LIFETIME;
  return localWrite(() => removeRows('reports', row => Date.parse(row.created_at) <= cutoff));
}

// Use the score returned by runScan, never a client-supplied score. Older
// cached pages can still run a check without saving contact details.
async function saveReport(input, report) {
  const tags = attribution(input);
  const entry = input.terms_version === 'report-v1' ? {
    email: String(input.email).trim().toLowerCase(), score: report.score.value,
    ...tags, terms_version: 'report-v1',
  } : null;
  const db = remote();
  if (db) return remoteWrite(db, { kind: 'report', ...tags, entry });
  return localWrite(async () => {
    const at = new Date().toISOString();
    if (entry) await append('reports', { ...entry, created_at: at });
    await append('events', { type: 'scan', ...tags, at });
  });
}

async function joinWaitlist(input) {
  const tags = attribution(input);
  const review_style = input.review_style ?? null;
  const row = {
    email: input.email, interest: input.interest, feedback: input.feedback, ...tags,
    review_style, consent_text: review_style ? REVIEW_CONSENT : CONSENT_TEXT,
  };
  const db = remote();
  if (db) return remoteWrite(db, { kind: 'waitlist', entry: row });
  return localWrite(async () => {
    if ((await readRows('waitlist')).some(r => r.email === row.email)) return;
    const at = new Date().toISOString();
    await append('waitlist', { ...row, confirmed: false, created_at: at });
    await append('events', { type: 'signup', ...tags, detail: row.interest, review_style, at });
  });
}

async function logEvent(input) {
  const { type, detail } = input;
  if (!EVENT_TYPES.includes(type)) return;
  const choice = type === 'survey_answer' || type === 'offer_click';
  if (type === 'survey_answer' && !PRIORITIES.includes(detail)) return;
  if (type === 'offer_click' && !OFFER_ENTRIES.includes(detail)) return;
  const event = { type, ...attribution(input), detail: choice ? detail : null };
  const db = remote();
  if (db) return remoteWrite(db, { kind: 'event', ...event });
  return localWrite(() => append('events', { ...event, at: new Date().toISOString() }));
}

async function forgetLead(email) {
  if (typeof email !== 'string' || !email.trim()) return;
  const address = email.trim().toLowerCase();
  const db = remote();
  if (db) return remoteWrite(db, { kind: 'forget', email: address });
  return localWrite(async () => {
    for (const name of ['reports', 'waitlist', 'leads']) {
      await removeRows(name, row => row.email === address);
    }
  });
}

module.exports = { joinWaitlist, logEvent, saveReport, forgetLead, expireLocalReports, EVENT_TYPES, INTERESTS, REVIEW_STYLES };
