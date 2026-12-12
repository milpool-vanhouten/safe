'use strict';

// Where leads and funnel events are kept.
//
//   - If SUPABASE_URL and SUPABASE_KEY are set: the database (see
//     supabase/schema.sql). SUPABASE_KEY is the project's publishable key. It
//     can only call the three functions in that file; it cannot read anything.
//   - Otherwise, when running locally: data/leads.jsonl and data/events.jsonl.
//
// Leads are saved with confirmed = false. Nothing here proves the person who
// ran the check owns the address, so send a confirmation email and only mail
// people who click it.

const fs = require('fs');
const path = require('path');

const CONSENT_TEXT = 'v2: scam and leak alerts by email, unsubscribe any time';
const DATA_DIR = path.join(__dirname, '..', 'data');
const EVENT_TYPES = ['view', 'scan', 'offer_click', 'password_check'];

const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const cleanSource = (v) => clip(v, 60).replace(/[^\w .:/-]/g, '') || null;

function remote() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_KEY;
  return url && key ? { url: url.replace(/\/$/, ''), key } : null;
}

async function rpc(db, fn, args) {
  const headers = { apikey: db.key, 'content-type': 'application/json' };
  if (db.key.startsWith('eyJ')) headers.authorization = `Bearer ${db.key}`;
  const res = await fetch(`${db.url}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`${fn} returned ${res.status}`);
}

async function appendLocal(file, row) {
  if (process.env.VERCEL) throw new Error('no store configured');
  await fs.promises.mkdir(DATA_DIR, { recursive: true });
  await fs.promises.appendFile(path.join(DATA_DIR, file), JSON.stringify(row) + '\n');
}

async function saveLead({ email, firstName, lastName, state, score, breachCount, source }) {
  const lead = {
    email: clip(email, 254).toLowerCase(),
    first_name: clip(firstName, 40) || null,
    last_name: clip(lastName, 40) || null,
    state: /^[A-Za-z]{2}$/.test(state || '') ? state.toUpperCase() : null,
    risk_score: score.value,
    risk_label: score.label,
    breach_count: breachCount,
    source: cleanSource(source),
    consent_text: CONSENT_TEXT,
  };
  const db = remote();
  if (db) return rpc(db, 'safe_capture_lead', { p: lead });
  return appendLocal('leads.jsonl', { ...lead, confirmed: false, updated_at: new Date().toISOString() });
}

async function logEvent({ type, source, detail }) {
  if (!EVENT_TYPES.includes(type)) return;
  const event = { p_type: type, p_source: cleanSource(source), p_detail: clip(detail, 40).replace(/[^\w .-]/g, '') || null };
  const db = remote();
  if (db) return rpc(db, 'safe_log_event', event);
  return appendLocal('events.jsonl', { type, source: event.p_source, detail: event.p_detail, at: new Date().toISOString() });
}

// "Delete my details" from the privacy page.
async function forgetLead(email) {
  email = clip(email, 254).toLowerCase();
  if (!email) return;
  const db = remote();
  if (db) return rpc(db, 'safe_forget_lead', { p_email: email });
  const file = path.join(DATA_DIR, 'leads.jsonl');
  let lines;
  try {
    lines = (await fs.promises.readFile(file, 'utf8')).split('\n').filter(Boolean);
  } catch {
    return;
  }
  const kept = lines.filter((l) => {
    try {
      return JSON.parse(l).email !== email;
    } catch {
      return true;
    }
  });
  await fs.promises.writeFile(file, kept.length ? kept.join('\n') + '\n' : '');
}

module.exports = { saveLead, logEvent, forgetLead, EVENT_TYPES };
