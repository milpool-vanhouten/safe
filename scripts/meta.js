'use strict';

// Used by the offline dashboard and tests. The inputs are daily aggregates.
// Ad IDs stay strings and amounts stay integer cents until presentation.
const Meta = (() => {
  const metrics = ['views','starts','errors','reports','displayed','primary_clicks','followup_clicks','opens','signups','recovery','removal','other','monitoring'];
  const header = ['day','ad_id', ...metrics];
  const number = (value, field) => {
    if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw Error('Check the ' + field + ' column. Use whole numbers.');
    return Number(value);
  };
  function cents(s) {
    if (!/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(s)) throw Error('Use USD spend with at most two decimal places.');
    const [whole, fraction = ''] = s.replace(/[$,]/g, '').split('.');
    return number(whole + fraction.padEnd(2, '0'), 'spend');
  }
  function csv(input) {
    const lines = [];
    let row = [], field = '', quoted = false;
    const text = input.replace(/^\uFEFF/, '').replace(/\r\n?/g,'\n') + '\n';
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (c === '"') {
        if (quoted && text[i+1] === '"') { field += '"'; i++; }
        else quoted = !quoted;
      } else if (!quoted && (c === ',' || c === '\n')) {
        row.push(field.trim());
        field = '';
        if (c === '\n') {
          if (row.some(Boolean)) lines.push(row);
          row = [];
        }
      } else field += c;
    }
    if (quoted || !lines.length) throw Error('Choose a valid CSV file with headers.');
    const keys = lines.shift().map(k => k.toLowerCase());
    if (new Set(keys).size !== keys.length) throw Error('Duplicate column names in CSV.');
    if (keys.some(k => /email|score|feedback|phone/.test(k))) throw Error('Use aggregate exports only. Remove personal data.');
    return { keys, rows: lines.map(r => {
      if (r.length !== keys.length) throw Error('Check the CSV format. A row has the wrong number of columns.');
      return Object.fromEntries(keys.map((k,i) => [k, r[i]]));
    }) };
  }
  function reviewCounts(value, data) {
    if (!value) return {};
    let counts;
    try {
      counts = JSON.parse(value);
    } catch {
      throw Error('Check the review_counts column in your Watchful Cyber export.');
    }
    if (!counts || typeof counts !== 'object' || Array.isArray(counts)) {
      throw Error('Expected grouped review counts.');
    }
    const remaining = { ...data };
    for (const [pair, count] of Object.entries(counts)) {
      const [topic, style, extra] = pair.split('/');
      if (extra !== undefined || !['recovery','removal','monitoring','other','unspecified'].includes(topic)
          || !['plan','together','assisted','unspecified'].includes(style)
          || !Number.isSafeInteger(count) || count < 0) {
        throw Error('Invalid review preference or count.');
      }
      const group = topic === 'unspecified' ? 'other' : topic;
      remaining[group] -= count;
      if (remaining[group] < 0) throw Error('Review counts exceed signups for this priority.');
    }
    return counts;
  }
  function parse(input, isSpend) {
    const {keys,rows} = csv(input);
    const seen = new Set();
    // Exports from before monitoring was added have no monitoring column.
    const hasMonitoring = keys.includes('monitoring');
    const required = isSpend ? ['ad id','amount spent (usd)','link clicks'] :
      header.filter(column => column !== 'monitoring' || hasMonitoring);
    for (const col of required) if (!keys.includes(col)) throw Error('Missing column “' + col + '”. Check the export format.');
    if (isSpend && !rows.length) throw Error('No rows in the Meta export.');
    return rows.map(r => {
      const day = isSpend ? r.day || r['reporting starts'] : r.day;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) ||
          new Date(day).toISOString().slice(0,10) !== day) throw Error('Use daily dates in YYYY-MM-DD format.');
      if (isSpend && !r.day && r['reporting ends'] !== day) throw Error('Use a daily Meta breakdown without totals.');
      const ad_id = isSpend ? r['ad id'] : r.ad_id;
      if (!/^\d{1,30}$/.test(ad_id) && (isSpend || ad_id !== 'unattributed')) {
        throw Error('Check the ad IDs. Use the unedited export to preserve long numbers.');
      }
      const key = day + '/' + ad_id;
      if (seen.has(key)) throw Error('Duplicate ad and day. Export each ad once per day without extra breakdowns.');
      seen.add(key);
      if (isSpend) return { day, ad_id, name:r['ad name'], spend:cents(r['amount spent (usd)']),
        clicks:number(r['link clicks'] || '0', 'link clicks') };
      const data = Object.fromEntries(metrics.map(metric => [
        metric, metric === 'monitoring' && !hasMonitoring ? 0 : number(r[metric], metric),
      ]));
      if (data.signups !== data.recovery + data.removal + data.monitoring + data.other) {
        throw Error('Signup breakdown does not match the total.');
      }
      return { day, ad_id, ...data, reviews: reviewCounts(r.review_counts, data) };
    });
  }
  function summarize(spend, events, from, to) {
    const result = new Map();
    const empty = (ad_id, name) => ({ad_id, name, spend:0, clicks:0, days:0, tracked:0, missing:0, reviews:{},
      ...Object.fromEntries(metrics.map(k => [k,0]))});
    function addReviews(target, source) {
      for (const [pair, count] of Object.entries(source.reviews || {})) {
        target.reviews[pair] = (target.reviews[pair] || 0) + count;
      }
    }
    function item(row) {
      if (!result.has(row.ad_id)) result.set(row.ad_id, empty(row.ad_id, row.name));
      return result.get(row.ad_id);
    }
    const paid = new Set();
    const within = row => row.day >= from && row.day <= to;
    for (const row of spend.filter(within)) {
      paid.add(row.day + '/' + row.ad_id);
      const a = item(row);
      a.days++;
      a.spend += row.spend;
      a.clicks += row.clicks;
    }
    for (const row of events.filter(within)) {
      const a = item(row);
      a.tracked++;
      if (!paid.has(row.day + '/' + row.ad_id)) a.missing++;
      for (const k of metrics) a[k] += row[k];
      addReviews(a, row);
    }
    const total = empty(null, 'All paid ads');
    const ads = [...result.values()].sort((a,b) => b.spend - a.spend);
    for (const a of ads) {
      if (!a.days) continue;
      for (const k of ['days','tracked','missing','spend','clicks', ...metrics]) total[k] += a[k];
      addReviews(total, a);
    }
    for (const a of [total,...ads]) {
      a.cpc = a.clicks ? a.spend / 100 / a.clicks : null;
      a.cpr = a.days && !a.missing && a.reports ? a.spend / 100 / a.reports : null;
      a.cpa = a.days && !a.missing && a.signups ? a.spend / 100 / a.signups : null;
    }
    return { ads, total };
  }
  return { header, metrics, parse, summarize };
})();
if (typeof module !== 'undefined') module.exports = Meta;
