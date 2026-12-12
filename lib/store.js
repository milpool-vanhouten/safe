'use strict';

// Where leads and funnel events are kept.
//
//   - If SUPABASE_URL and SUPABASE_KEY are set: the database (see
//     supabase/schema.sql), through the safe-store function. SUPABASE_KEY is
//     the project's public (anon) key, which that function requires.
//   - Otherwise, when running locally: data/leads.jsonl and data/events.jsonl.
//
// Leads are saved with confirmed = false. Nothing here proves the person who
// ran the check owns the address, so send a confirmation email and only mail
// people who click it.

const fs = require('fs');
const path = require('path');

// Only saved when the visitor ticks the (unticked by default) alerts box.
const CONSENT_TEXT = 'v3: ticked box: email me if my address shows up in a new data breach; unsubscribe any time';
const DATA_DIR = path.join(__dirname, '..', 'data');
const EVENT_TYPES = ['view', 'scan', 'offer_click', 'password_check'];

const clip = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
const cleanSource = (v) => clip(v, 60).replace(/[^\w .:/-]/g, '') || null;

function remote() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_KEY;
  return url && key ? { url: url.replace(/\/$/, ''), key } : null;
}

// The database's automatic API is switched off, so writes go through one small
// function hosted next to it (supabase/functions/safe-store). It accepts three
// kinds of request and returns no data.
async function remoteWrite(db, body) {
  const res = await fetch(`${db.url}/functions/v1/safe-store`, {
    method: 'POST',
    headers: { authorization: `Bearer ${db.key}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
  });
  if (!res.ok) throw new Error(`${body.kind} returned ${res.status}`);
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
  if (db) return remoteWrite(db, { kind: 'lead', lead });
  return appendLocal('leads.jsonl', { ...lead, confirmed: false, updated_at: new Date().toISOString() });
}

async function logEvent({ type, source, detail }) {
  if (!EVENT_TYPES.includes(type)) return;
  const event = { p_type: type, p_source: cleanSource(source), p_detail: clip(detail, 40).replace(/[^\w .-]/g, '') || null };
  const db = remote();
  if (db) return remoteWrite(db, { kind: 'event', type, source: event.p_source, detail: event.p_detail });
  return appendLocal('events.jsonl', { type, source: event.p_source, detail: event.p_detail, at: new Date().toISOString() });
}

// "Delete my details" from the privacy page.
async function forgetLead(email) {
  email = clip(email, 254).toLowerCase();
  if (!email) return;
  const db = remote();
  if (db) return remoteWrite(db, { kind: 'forget', email });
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
