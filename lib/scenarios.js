'use strict';

// Our own analysis layer: given the mix of details that leaked, what does that
// mix make possible? Each item lists the leaked details it depends on, so the
// visitor can see why it applies to them. These describe what could happen,
// not what has happened. Written in plain, short sentences on purpose.

const SCENARIOS = [
  {
    title: 'Unexpected sign-in alerts',
    how: 'Someone could try an old password on another account. If you receive a sign-in alert, open the app directly to review recent activity.',
    needs: (has) => has('passwords'),
    because: ['passwords'],
  },
  {
    title: 'Credit applications you didn’t start',
    how: 'If you receive a notice about an unfamiliar loan or credit account, contact the lender using a number from its official website.',
    needs: (has) => has('govId') || (has('dob') && has('address')),
    because: ['govId', 'dob', 'address'],
  },
  {
    title: 'A sudden loss of phone service',
    how: 'An unexpected message about a SIM change or a sudden loss of service can signal a number transfer. Contact your carrier right away.',
    needs: (has) => has('phone') && (has('dob') || has('address') || has('govId') || has('security')),
    because: ['phone', 'dob', 'address', 'govId', 'security'],
  },
  {
    title: 'Calls that sound like your bank',
    how: 'Even a caller who knows your address could be impersonating your bank. Hang up and call the number on your card.',
    needs: (has) => has('phone'),
    because: ['phone', 'address', 'financial'],
  },
  {
    title: 'Messages that quote an old password',
    how: 'A real password in a threatening email may come from an old breach. Change it anywhere you still use it.',
    needs: (has) => has('passwords'),
    because: ['passwords'],
  },
  {
    title: 'Personalized delivery scams',
    how: 'A message with your address might still be fake. Check your order in the retailer’s app before paying an unexpected fee.',
    needs: (has, ctx) => has('address') || ctx.listed,
    because: ['address'],
    listedNote: true,
  },
  {
    title: 'Fake account warnings',
    how: 'A familiar company name can make a fake warning look convincing. Open the service directly instead of following a link in the message.',
    needs: (has, ctx) => ctx.count > 0,
    because: [],
    always: 'Email addresses and service names',
  },
];

function buildScenarios(summary, { listed = false } = {}) {
  const labels = new Map(summary.sensitive.map((s) => [s.key, s.label]));
  const has = (key) => labels.has(key);
  const ctx = { listed, count: summary.count };

  return SCENARIOS.filter((s) => s.needs(has, ctx))
    .map((s) => {
      const because = s.because.filter(has).map((k) => labels.get(k));
      if (s.always) because.push(s.always);
      if (s.listedNote && listed) because.push('Possible name matches');
      return { title: s.title, how: s.how, because };
    })
    .slice(0, 4);
}

module.exports = { buildScenarios };
