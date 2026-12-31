'use strict';

const crypto = require('crypto');
const { checkListings } = require('./brokers');
const { buildScenarios } = require('./scenarios');

// What one scan does:
//   1. Breach records from two independent databases, merged and de-duplicated.
//   2. Public pastes that include the address.
//   3. Any public profile tied to the email (Gravatar).
//   4. Live record counts on the people-search sites that allow a lookup.
//   5. Our own scoring and "how this could be used" analysis on top.
// A sixth check, whether a password is in criminals' lists, runs in the
// visitor's browser so the password never reaches this server.
//
// The terms of the two breach databases for commercial use have not been
// confirmed. Check them, or swap in a paid source, before taking real traffic.

const XPOSED_API = 'https://api.xposedornot.com/v1/breach-analytics?email=';
const LEAKCHECK_API = 'https://leakcheck.io/api/public?check=';
const GRAVATAR_API = 'https://api.gravatar.com/v3/profiles/';
const USER_AGENT = 'exposure-scan/0.2';
const MAX_ITEMS = 100;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const isValidEmail = (e) => typeof e === 'string' && e.length <= 254 && EMAIL_RE.test(e);

// Kinds of exposed data that matter most to a fraudster, in the order shown.
const SENSITIVE = [
  { key: 'passwords', label: 'Passwords', test: /password/i },
  { key: 'govId', label: 'ID numbers', test: /social security|government|passport|national id/i },
  { key: 'financial', label: 'Financial details', test: /credit card|bank account|account balance|income/i },
  { key: 'address', label: 'Addresses', test: /physical address/i },
  { key: 'phone', label: 'Phone numbers', test: /phone/i },
  { key: 'dob', label: 'Dates of birth', test: /dates? of birth/i },
  { key: 'security', label: 'Security answers', test: /security question|maiden name/i },
];

// The second database reports field names rather than descriptions.
const FIELD_LABELS = {
  password: 'Passwords',
  ssn: 'Social Security numbers',
  passport: 'Passport numbers',
  dob: 'Dates of birth',
  phone: 'Phone numbers',
  address: 'Physical addresses',
  street: 'Physical addresses',
  zip: 'Physical addresses',
  cc: 'Credit card details',
  iban: 'Bank account numbers',
};

class ScanError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

async function getJson(url, ms) {
  const res = await fetch(url, {
    headers: { accept: 'application/json', 'user-agent': USER_AGENT },
    signal: AbortSignal.timeout(ms),
  });
  if (res.status === 429) throw new ScanError('busy', 'A breach database is busy.');
  let data = null;
  try {
    data = await res.json();
  } catch {
    /* handled by callers */
  }
  return { status: res.status, ok: res.ok, data };
}

async function fetchXposed(email) {
  const { ok, status, data } = await getJson(XPOSED_API + encodeURIComponent(email), 20000);
  if (!ok || !data) throw new ScanError('upstream', `Breach database returned ${status}.`);
  const details = data.ExposedBreaches && data.ExposedBreaches.breaches_details;
  const breaches = (Array.isArray(details) ? details : []).map((b) => ({
    name: String(b.breach || 'Unknown'),
    domain: String(b.domain || ''),
    year: parseInt(b.xposed_date, 10) || null,
    records: Number(b.xposed_records) || null,
    data: String(b.xposed_data || '')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean),
    passwordRisk: String(b.password_risk || 'unknown'),
    details: String(b.details || '').replace(/<[^>]*>/g, '').slice(0, 500),
  }));
  const pastes = Number(data.PastesSummary && data.PastesSummary.cnt) || 0;
  return { breaches, pastes };
}

async function fetchLeakCheck(email) {
  const { ok, status, data } = await getJson(LEAKCHECK_API + encodeURIComponent(email), 12000);
  if (!ok || !data) throw new ScanError('upstream', `Second breach database returned ${status}.`);
  if (!data.success) {
    if (/not found/i.test(String(data.error || ''))) return { breaches: [], fields: [] };
    throw new ScanError('upstream', 'Second breach database refused the lookup.');
  }
  const breaches = (Array.isArray(data.sources) ? data.sources : [])
    .filter((s) => s && s.name)
    .map((s) => ({
      name: String(s.name).slice(0, 80),
      domain: '',
      year: parseInt(s.date, 10) || null,
      records: null,
      data: [],
      passwordRisk: 'unknown',
      details: '',
    }));
  const fields = (Array.isArray(data.fields) ? data.fields : []).map(String);
  return { breaches, fields };
}

async function fetchPublicProfile(email) {
  const hash = crypto.createHash('sha256').update(email).digest('hex');
  const { status, ok, data } = await getJson(GRAVATAR_API + hash, 6000);
  if (status === 404 || !ok || !data) return null;
  const text = (v, n = 80) => String(v || '').replace(/[<>]/g, '').slice(0, n);
  const https = (u) => (/^https:\/\//.test(String(u || '')) ? String(u).slice(0, 300) : '');
  return {
    service: 'Gravatar',
    displayName: text(data.display_name),
    profileUrl: https(data.profile_url),
    avatarUrl: https(data.avatar_url),
    location: text(data.location),
    jobTitle: text(data.job_title),
    company: text(data.company),
    accounts: (Array.isArray(data.verified_accounts) ? data.verified_accounts : [])
      .slice(0, 8)
      .map((a) => ({ label: text(a.service_label, 40), url: https(a.url) }))
      .filter((a) => a.label),
  };
}

// The two databases name breaches differently ("Chegg" and "Chegg.com"), so
// compare on a stripped-down form of the name.
const normalize = (s) =>
  String(s)
    .toLowerCase()
    .replace(/\(.*?\)/g, '')
    .replace(/\.(com|net|org|io|co|ru|de|fr|uk|us|tv|me|info|biz|gg|cc|in|br|pl|jp|cn|ca|au|it|es|nl)\b/g, '')
    .replace(/[^a-z0-9]/g, '');

function mergeBreaches(primary, secondary) {
  const seen = new Set();
  for (const b of primary) {
    seen.add(normalize(b.name));
    if (b.domain) seen.add(normalize(b.domain));
  }
  const merged = primary.slice();
  for (const b of secondary) {
    const key = normalize(b.name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    merged.push(b);
  }
  return merged.sort((a, b) => (b.year || 0) - (a.year || 0));
}

function summarize(items, extraFields = [], pastes = 0) {
  const years = items.map((i) => i.year).filter(Boolean);
  const typeCounts = new Map();
  for (const item of items) for (const t of item.data) typeCounts.set(t, (typeCounts.get(t) || 0) + 1);

  // Field names from the second database are not tied to a single breach, so
  // they can add a category but not a count.
  const extraLabels = [...new Set(extraFields.map((f) => FIELD_LABELS[f.toLowerCase()]).filter(Boolean))];

  const sensitive = SENSITIVE.map((s) => {
    const count = items.filter((i) => i.data.some((t) => s.test.test(t))).length;
    if (count > 0) return { key: s.key, label: s.label, count };
    if (extraLabels.some((l) => s.test.test(l))) return { key: s.key, label: s.label, count: null };
    return null;
  }).filter(Boolean);

  const withPasswords = items.filter((i) => i.data.some((t) => /password/i.test(t)));
  const passwords = {
    plaintext: withPasswords.filter((i) => i.passwordRisk === 'plaintext').length,
    easyToCrack: withPasswords.filter((i) => i.passwordRisk === 'easytocrack').length,
    hardToCrack: withPasswords.filter((i) => i.passwordRisk === 'hardtocrack').length,
    unknown: withPasswords.filter((i) => !['plaintext', 'easytocrack', 'hardtocrack'].includes(i.passwordRisk)).length,
  };

  return {
    count: items.length,
    firstYear: years.length ? Math.min(...years) : null,
    lastYear: years.length ? Math.max(...years) : null,
    dataTypes: [...typeCounts.entries()].sort((a, b) => b[1] - a[1]).map(([name, count]) => ({ name, count })),
    sensitive,
    passwords,
    pastes,
  };
}

// A deliberately simple score, so every point can be explained to the visitor.
function score(summary, now = new Date()) {
  if (summary.count === 0) return { value: 0, label: 'None found', reasons: [] };
  const has = (key) => summary.sensitive.some((s) => s.key === key);
  const reasons = [];
  let value = Math.min(40, summary.count * 4);
  reasons.push(`Your email appears in ${summary.count.toLocaleString('en-US')} data breach${summary.count === 1 ? '' : 'es'}.`);

  const weak = summary.passwords.plaintext + summary.passwords.easyToCrack;
  if (weak > 0) {
    value += 20;
    reasons.push(`${weak} ${weak === 1 ? 'breach involved' : 'breaches involved'} weak or missing password protection.`);
  } else if (has('passwords')) {
    value += 8;
    reasons.push('At least one breach involved passwords.');
  }
  if (has('govId') || has('financial')) {
    value += 15;
    reasons.push('The records included ID numbers or financial information.');
  }
  if (has('address') || has('phone')) {
    value += 12;
    reasons.push('The records included phone numbers or addresses.');
  }
  if (has('dob') || has('security')) {
    value += 5;
    reasons.push('The records included dates of birth or security answers.');
  }
  if (summary.lastYear && summary.lastYear >= now.getFullYear() - 2) {
    value += 8;
    reasons.push(`The most recent dated breach was in ${summary.lastYear}.`);
  }
  value = Math.min(100, value);
  const label = value >= 85 ? 'Very high' : value >= 65 ? 'High' : value >= 35 ? 'Medium' : 'Low';
  return { value, label, reasons };
}

async function runScan({ email, firstName, lastName, state }) {
  email = String(email || '').trim().toLowerCase();
  if (!isValidEmail(email)) throw new ScanError('invalid', 'Enter a valid email address.');

  const person = {
    firstName: String(firstName || '').trim().slice(0, 40),
    lastName: String(lastName || '').trim().slice(0, 40),
    state: String(state || '').trim(),
  };

  const [xposed, leakcheck, profile, listings] = await Promise.allSettled([
    fetchXposed(email),
    fetchLeakCheck(email),
    fetchPublicProfile(email),
    checkListings(person),
  ]);

  // The report needs at least one breach database to have answered.
  if (xposed.status === 'rejected' && leakcheck.status === 'rejected') {
    const busy = [xposed.reason, leakcheck.reason].some((e) => e && e.code === 'busy');
    throw new ScanError(busy ? 'busy' : 'upstream', 'We could not reach the breach records just now. Please try again in a minute.');
  }

  const primary = xposed.status === 'fulfilled' ? xposed.value : { breaches: [], pastes: 0 };
  const secondary = leakcheck.status === 'fulfilled' ? leakcheck.value : { breaches: [], fields: [] };
  const all = mergeBreaches(primary.breaches, secondary.breaches);
  const summary = summarize(all, secondary.fields, primary.pastes);
  const brokers = listings.status === 'fulfilled' ? listings.value : [];
  const listed = brokers.some((b) => b.live && b.live.count > 0);

  return {
    score: score(summary),
    summary,
    scenarios: buildScenarios(summary, { listed }),
    breaches: all.slice(0, MAX_ITEMS),
    brokers,
    publicProfile: profile.status === 'fulfilled' ? profile.value : null,
    checks: {
      breachDatabases: [xposed, leakcheck].filter((r) => r.status === 'fulfilled').length,
      listingsChecked: brokers.filter((b) => b.live).length,
    },
  };
}

module.exports = { runScan, ScanError, isValidEmail, summarize, score, mergeBreaches };
