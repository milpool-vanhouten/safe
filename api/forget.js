'use strict';

// POST /api/forget  { email }
//
// The "delete my details" form on the privacy page. Always answers the same
// way, so it can't be used to find out whether an address is on the list.

const { forgetLead } = require('../lib/store');
const { readBody, send, clientIp, limiter } = require('../lib/http');

const limited = limiter(10, 10 * 60 * 1000);

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  if (limited(clientIp(req))) return send(res, 429, { error: 'Too many requests. Try again in a few minutes.' });

  const body = await readBody(req);
  try {
    await forgetLead(body.email);
  } catch (err) {
    console.error('forget failed:', err && err.message);
    return send(res, 500, { error: 'Something went wrong. Please try again.' });
  }
  send(res, 200, { ok: true });
};
