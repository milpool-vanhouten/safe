'use strict';

// Saving a report does not enroll the visitor in the Plus waitlist.

const { runScan, ScanError } = require('../lib/scan');
const { saveReport } = require('../lib/store');
const { readBody, send, clientIp, limiter } = require('../lib/http');

const limited = limiter(10, 10 * 60 * 1000);
const STATUS = { invalid: 400, busy: 503, upstream: 502 };

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  if (limited(clientIp(req))) return send(res, 429, { error: 'Too many checks from this connection. Try again in a few minutes.' });

  try {
    const body = await readBody(req);
    const report = await runScan(body);
    try {
      await saveReport(body, report);
    } catch {
      console.error('Report storage unavailable');
      return send(res, 503, { error: 'We couldn’t complete your report. Please try again shortly.' });
    }
    send(res, 200, report);
  } catch (err) {
    if (err instanceof ScanError) return send(res, STATUS[err.code] || 500, { error: err.message, code: err.code });
    console.error('Scan failed');
    send(res, 500, { error: 'Something went wrong running the check.' });
  }
};
