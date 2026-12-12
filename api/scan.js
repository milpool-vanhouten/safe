'use strict';

// POST /api/scan  { email, firstName, lastName, state, alerts, source }
//
// Runs the check, returns the report to the browser and logs a "scan" event.
// The email is saved only when the visitor ticked the alerts box (alerts: 'on').
// Email addresses are never written to the logs.

const { runScan, ScanError } = require('../lib/scan');
const { saveLead, logEvent } = require('../lib/store');
const { readBody, send, clientIp, limiter } = require('../lib/http');

const limited = limiter(10, 10 * 60 * 1000);
const STATUS = { invalid: 400, busy: 503, upstream: 502 };

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  if (limited(clientIp(req))) return send(res, 429, { error: 'Too many checks from this connection. Try again in a few minutes.' });

  try {
    const body = await readBody(req);
    const report = await runScan(body);
    const saved = await Promise.allSettled([
      body.alerts === 'on' ? saveLead({ ...body, score: report.score, breachCount: report.summary.count }) : null,
      logEvent({ type: 'scan', source: body.source, detail: report.score.label }),
    ]);
    for (const s of saved) if (s.status === 'rejected') console.error('not saved:', s.reason && s.reason.message);
    send(res, 200, report);
  } catch (err) {
    if (err instanceof ScanError) return send(res, STATUS[err.code] || 500, { error: err.message, code: err.code });
    console.error('scan failed:', err && err.message);
    send(res, 500, { error: 'Something went wrong running the check.' });
  }
};
