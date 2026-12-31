'use strict';

// Client-side funnel events. Scan counts and signups come from their own endpoints.

const { logEvent, EVENT_TYPES } = require('../lib/store');
const { readBody, send, clientIp, limiter } = require('../lib/http');

const limited = limiter(60, 10 * 60 * 1000);

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  if (limited(clientIp(req))) return send(res, 204);

  const body = await readBody(req);
  // Only client milestones are allowed here. Conversions are server-only.
  if (EVENT_TYPES.includes(body?.type)) {
    try {
      await logEvent(body);
    } catch {
      console.error('Event not saved');
    }
  }
  send(res, 204);
};
