'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { test, beforeEach, after } = require('node:test');

// A local copy keeps fixtures and erasure completely separate from real signups.
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'watchful-test-'));
after(() => fs.rmSync(root, { recursive: true, force: true }));
for (const dir of ['lib', 'api']) fs.cpSync(path.join(__dirname, '..', dir), path.join(root, dir), { recursive: true });
for (const key of ['SUPABASE_KEY', 'SUPABASE_URL', 'SAFE_STORE_SECRET', 'VERCEL']) delete process.env[key];
const waitlist = require(path.join(root, 'api/waitlist'));
const forget = require(path.join(root, 'api/forget'));
const event = require(path.join(root, 'api/event'));
const file = name => path.join(root, 'data', name + '.jsonl');
const read = name => fs.readFileSync(file(name), 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
const signup = {
  email: 'Guest@example.com ', interest: 'recovery', consent: true,
  source: 'social', campaign: 'privacy_test', creative: 'ad-a',
};

// Keep each test's simulated visitor within its own rate-limit window.
let visitor = 0;
beforeEach(() => { visitor++; });
async function post(handler, body) {
  const res = { setHeader() {}, end(text) { if (text) this.json = JSON.parse(text); } };
  await handler({ method: 'POST', body, headers: {}, socket: { remoteAddress: '192.0.2.' + visitor } }, res);
  return res.statusCode;
}

test('waitlist requires a valid address, a supported interest and explicit consent', async () => {
  for (const invalid of [{ email: 'invalid' }, { interest: 'unknown' }, { consent: 'true' }]) {
    assert.equal(await post(waitlist, { ...signup, ...invalid }), 400);
  }
  assert.ok(!fs.existsSync(file('waitlist')));
});

test('concurrent repeats preserve the original signup, omit scan data and support deletion', async () => {
  const results = await Promise.all([
    post(waitlist, { ...signup, firstName: 'Secret', score: 100, breaches: ['Secret'] }),
    post(waitlist, { ...signup, email: 'guest@example.com', interest: 'both', source: 'other' }),
  ]);
  assert.deepEqual(results, [200, 200]);
  const rows = read('waitlist');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].email, 'guest@example.com');
  assert.equal(rows[0].confirmed, false);
  assert.match(rows[0].consent_text, /Watchful Plus waitlist/);
  assert.equal(rows[0].interest, 'recovery');
  assert.equal(rows[0].creative, 'ad-a');
  assert.ok(!('score' in rows[0]) && !('firstName' in rows[0]) && !('breaches' in rows[0]));
  fs.writeFileSync(file('leads'), JSON.stringify({ email: rows[0].email }) + '\n');
  await post(waitlist, { ...signup, email: 'other@example.com', interest: 'removal' });
  assert.equal(await post(forget, { email: signup.email }), 200);
  assert.deepEqual(read('leads'), []);
  assert.deepEqual(read('waitlist').map(r => r.email), ['other@example.com']);
  assert.equal(await post(forget, { email: signup.email }), 200);
});

test('events drop free text and cannot masquerade as a check or a signup', async () => {
  const before = read('events').length;
  for (const type of ['scan', 'signup', 'waitlist', 'survey_answer', 'view']) {
    await post(event, { type, detail: signup.email, source: signup.email, campaign: 'https://example.com' });
  }
  const rows = read('events').slice(before);
  assert.deepEqual(rows.map(row => row.type), ['view']);
  assert.ok(!JSON.stringify(rows).includes('example.com'));
});

test('store failure is never displayed as a successful registration', async () => {
  process.env.VERCEL = '1';
  try {
    assert.equal(await post(waitlist, signup), 503);
  } finally {
    delete process.env.VERCEL;
  }
});

test('skipped priorities stay separate from service choices and CTA placements', async () => {
  const email = 'no-priority@example.com';
  assert.equal(await post(waitlist, { ...signup, email, interest: 'unspecified' }), 200);
  assert.equal(read('waitlist').find(row => row.email === email).interest, 'unspecified');
  const before = read('events').length;
  for (const detail of ['primary', 'followup', 'unspecified']) {
    await post(event, { type: 'offer_click', detail });
    await post(event, { type: 'survey_answer', detail });
  }
  await post(event, { type: 'survey_answer', detail: 'removal' });
  assert.deepEqual(read('events').slice(before).map(row => [row.type, row.detail]), [
    ['offer_click', 'primary'], ['offer_click', 'followup'], ['survey_answer', 'removal'],
  ]);
});

test('optional feedback stays with the original signup and disappears on deletion', async () => {
  const email = 'opinion@example.com';
  const feedback = 'I want help closing old accounts. I don’t know where to start.';
  for (const invalid of [42, {}, ['text'], 'a'.repeat(301), 'before\0after']) {
    assert.equal(await post(waitlist, { ...signup, email, feedback: invalid }), 400);
  }
  assert.equal(await post(waitlist, { ...signup, email, feedback: '  ' + feedback + '  ' }), 200);
  await post(waitlist, { ...signup, email, feedback: 'Another comment' });
  assert.equal(read('waitlist').find(row => row.email === email).feedback, feedback);
  await post(event, { type: 'survey_answer', detail: 'recovery', feedback });
  assert.ok(!fs.readFileSync(file('events'), 'utf8').includes(feedback));
  assert.equal(await post(forget, { email }), 200);
  assert.ok(!fs.readFileSync(file('waitlist'), 'utf8').includes(feedback));
});

test('a blank answer or one at the limit works without selecting a priority', async () => {
  for (const [id, feedback] of ['  ', 'a'.repeat(300)].entries()) {
    const email = 'optional-' + id + '@example.com';
    assert.equal(await post(waitlist, { ...signup, email, interest: 'unspecified', feedback }), 200);
    assert.equal(read('waitlist').find(row => row.email === email).feedback, feedback.trim() || null);
  }
});

test('monitoring is saved as a distinct priority on signup and in survey analytics', async () => {
  const email = 'monitoring@example.com';
  const before = read('events').length;
  assert.equal(await post(event, { ...signup, type: 'survey_answer', detail: 'monitoring' }), 204);
  assert.equal(await post(waitlist, { ...signup, email, interest: 'monitoring' }), 200);
  assert.equal(read('waitlist').find(row => row.email === email).interest, 'monitoring');
  assert.deepEqual(read('events').slice(before).map(row => [row.type, row.detail]), [
    ['survey_answer', 'monitoring'], ['signup', 'monitoring'],
  ]);
});

test('a review keeps its first request and limits the ad data to coded preferences', async () => {
  const before = read('events').length;
  const review = {
    ...signup, email: 'review@example.com', interest: 'removal',
    feedback: 'I keep finding the listing again.', review_style: 'assisted',
  };
  assert.equal(await post(waitlist, { ...review, review_style: review.feedback }), 400);
  assert.equal(await post(waitlist, review), 200);
  assert.equal(await post(waitlist, { ...review, review_style: 'plan' }), 200);
  const saved = read('waitlist').find(row => row.email === review.email);
  assert.equal(saved.review_style, 'assisted');
  assert.match(saved.consent_text, /Watchful Plus review/);
  assert.equal(saved.feedback, review.feedback);
  const events = read('events').slice(before);
  assert.deepEqual(events.map(row => [row.type, row.detail, row.review_style]), [
    ['signup', 'removal', 'assisted'],
  ]);
  assert.ok(!JSON.stringify(events).includes(review.email));
  assert.ok(!JSON.stringify(events).includes(review.feedback));
  await post(forget, {email: review.email});
  assert.ok(!read('waitlist').some(row => row.email === review.email));
});

test('a new signup credits its first ad once and deletion leaves only the count', async () => {
  const email = 'test-attribution@example.com';
  const first = '12000000000000124';
  const before = read('events').length;
  await Promise.all([first, '12000000000000125'].map(ad_id =>
    post(waitlist, { ...signup, email, ad_id, source: 'meta', fbclid: 'secret' })));
  assert.equal(read('waitlist').find(r => r.email === email).ad_id, first);
  await post(forget, { email });
  const rows = read('events').slice(before);
  assert.deepEqual(rows.map(r => [r.type, r.ad_id]), [['signup', first]]);
  assert.doesNotMatch(JSON.stringify(rows), /@|secret/);
});

test('a report saves only the server score and minimal tags, including zero', async () => {
  const provider = require(path.join(root, 'lib/scan'));
  provider.runScan = async input => {
    if (input.email === 'fail@example.com') throw new provider.ScanError('upstream', 'Unavailable');
    return { score: { value: input.email.startsWith('Zero') ? 0 : 77 }, summary: { count: 2 }, breaches: ['private'] };
  };
  const scan = require(path.join(root, 'api/scan'));
  const args = { source: 'meta', ad_id: '12000000000000123', placement: 'feed', adset_id: '12345',
    publisher: 'fb', campaign_id: '456', terms_version: 'report-v1', score: 100,
    firstName: 'Confidential', fbclid: 'secret', email: 'Zero@example.com' };
  const before = read('events').length;
  assert.equal(await post(scan, { ...args, email: 'fail@example.com' }), 502);
  assert.equal(await post(scan, args), 200);
  assert.equal(await post(scan, { ...args, email: 'other-check@example.com', ad_id: '{{ad.id}}' }), 200);
  assert.equal(await post(scan, { ...args, terms_version: undefined }), 200);
  assert.deepEqual(read('reports').map(r => [r.email, r.score, r.ad_id]), [
    ['zero@example.com', 0, args.ad_id], ['other-check@example.com', 77, null],
  ]);
  assert.doesNotMatch(JSON.stringify(read('reports')), /secret|private|Confidential/);
  assert.equal(read('events').slice(before).filter(r => r.type === 'scan').length, 3);
  assert.doesNotMatch(JSON.stringify(read('events')), /@|secret|private|Confidential|"score"/);
  assert.ok(!read('waitlist').some(r => r.email === 'zero@example.com'));
  await post(forget, {email:args.email});
  assert.equal(read('reports').length, 1);
  fs.appendFileSync(file('reports'), JSON.stringify({ created_at: '2000-01-01T00:00:00Z' }) + '\n');
  await require(path.join(root,'lib/store')).expireLocalReports();
  assert.equal(read('reports').length, 1);
  assert.equal(read('reports')[0].score, 77);
});
