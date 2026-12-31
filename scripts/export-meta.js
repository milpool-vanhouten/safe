'use strict';

// Dev-only counterpart to safe_meta_daily. No report or waitlist file is read.
const fs = require('node:fs');
const path = require('node:path');
const { header, metrics } = require('./meta');
const timeZone = process.argv[2];
if (!timeZone) throw Error('Supply the Meta account time zone, e.g. America/New_York.');
const date = new Intl.DateTimeFormat('sv-SE', { timeZone, year:'numeric', month:'2-digit', day:'2-digit' });
const groups = new Map();
const file = path.join(__dirname,'../data/events.jsonl');
for (const line of fs.existsSync(file) ? fs.readFileSync(file,'utf8').split('\n') : []) {
  if (!line) continue;
  const e = JSON.parse(line);
  if (!['meta','paid_social','facebook'].includes(e.source)) continue;
  const day = date.format(new Date(e.at));
  const ad = /^\d{1,30}$/.test(e.ad_id) ? e.ad_id : 'unattributed';
  const key = day + ',' + ad;
  if (!groups.has(key)) groups.set(key, { ...Object.fromEntries(metrics.map(m => [m,0])), reviews: {} });
  const r = groups.get(key);
  const field = {view:'views',scan_start:'starts',scan_error:'errors',scan:'reports',
    report_view:'displayed',survey_view:'opens',signup:'signups'}[e.type];
  if (field) r[field]++;
  if (e.type === 'offer_click' && ['primary','followup'].includes(e.detail)) r[e.detail + '_clicks']++;
  if (e.type === 'signup') {
    r[['recovery','removal','monitoring'].includes(e.detail) ? e.detail : 'other']++;
    if (e.review_style) {
      const pair = e.detail + '/' + e.review_style;
      r.reviews[pair] = (r.reviews[pair] || 0) + 1;
    }
  }
}
console.log([...header, 'review_counts'].join(','));
for (const key of [...groups.keys()].sort()) {
  const row = groups.get(key);
  const reviews = JSON.stringify(row.reviews).replaceAll('"', '""');
  console.log([key, ...metrics.map(k => row[k]), '"' + reviews + '"'].join(','));
}
