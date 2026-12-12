'use strict';

// POST /api/event  { type, source, detail }
//
// Counts funnel steps: page views, offer clicks, password checks. No personal
// details are accepted or stored here.

const { logEvent, EVENT_TYPES } = require('../lib/store');
const { readBody, send, clientIp, limiter } = require('../lib/http');

const limited = limiter(60, 10 * 60 * 1000);

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  if (limited(clientIp(req))) return send(res, 204);

  const body = await readBody(req);
  // "scan" is recorded by the scan endpoint itself, so it can't be faked from here.
  if (EVENT_TYPES.includes(body.type) && body.type !== 'scan') {
    try {
      await logEvent(body);
    } catch (err) {
      console.error('event not saved:', err && err.message);
    }
  }
  send(res, 204);
};
