'use strict';

const { isValidEmail } = require('../lib/scan');
const { joinWaitlist, INTERESTS, REVIEW_STYLES } = require('../lib/store');
const { readBody, send, clientIp, limiter } = require('../lib/http');

const limited = limiter(10, 10 * 60 * 1000);

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'Use POST.' });
  if (limited(clientIp(req))) return send(res, 429, { error: 'Please wait a few minutes before trying again.' });

  const body = await readBody(req);
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!isValidEmail(email)) return send(res, 400, { error: 'Enter a valid email address.' });
  if (body.consent !== true || !INTERESTS.includes(body.interest)) {
    return send(res, 400, { error: 'Please confirm your waitlist request and try again.' });
  }
  if (body.review_style != null && (body.interest === 'both' || !REVIEW_STYLES.includes(body.review_style))) {
    return send(res, 400, { error: 'Please check how you’d like us to help.' });
  }
  const feedback = body.feedback ?? '';
  if (typeof feedback !== 'string' || feedback.length > 300 || feedback.includes('\0')) {
    return send(res, 400, { error: 'Please use up to 300 characters for your optional answer.' });
  }
  try {
    await joinWaitlist({ ...body, email, feedback: feedback.trim() || null });
    // Identical response for new and previously submitted addresses.
    send(res, 200, { ok: true });
  } catch {
    send(res, 503, { error: 'We couldn’t save your spot. Please try again in a moment.' });
  }
};
