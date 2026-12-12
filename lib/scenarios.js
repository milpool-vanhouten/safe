'use strict';

// Our own analysis layer: given the mix of details that leaked, what does that
// mix make possible? Each item lists the leaked details it depends on, so the
// visitor can see why it applies to them. These describe what could happen,
// not what has happened. Written in plain, short sentences on purpose.

const SCENARIOS = [
  {
    title: 'Someone logs in as you',
    how: 'Scammers take leaked passwords and try them on banks, email and shopping sites. If you used the same password in two places, they get in.',
    needs: (has) => has('passwords'),
    because: ['passwords'],
  },
  {
    title: 'Someone borrows money in your name',
    how: 'Your name, birthday, address and ID number are what a lender asks for. With those, someone else can get a loan or a credit card as you.',
    needs: (has) => has('govId') || (has('dob') && has('address')),
    because: ['govId', 'dob', 'address'],
  },
  {
    title: 'Someone takes over your phone number',
    how: 'With enough of your details, a scammer can talk a phone company into moving your number to their phone. Then the codes your bank texts you go to them.',
    needs: (has) => has('phone') && (has('dob') || has('address') || has('govId') || has('security')),
    because: ['phone', 'dob', 'address', 'govId', 'security'],
  },
  {
    title: 'A call from "your bank"',
    how: 'The caller knows your name, your number and often your address. So they sound real. They ask you to move your money somewhere "safe", or to read out a code.',
    needs: (has) => has('phone'),
    because: ['phone', 'address', 'financial'],
  },
  {
    title: 'The "I know your password" email',
    how: 'An email shows a real password you once used and demands money. It is a bluff. But it scares people, because the password is real.',
    needs: (has) => has('passwords'),
    because: ['passwords'],
  },
  {
    title: 'Scams that know where you live',
    how: 'Your home address and your family\'s names make fake delivery notices and "your grandchild is in trouble" calls sound true.',
    needs: (has, ctx) => has('address') || ctx.listed,
    because: ['address'],
    listedNote: true,
  },
  {
    title: 'Fake emails from companies you really use',
    how: 'Scammers know which companies you have accounts with. So their fake "problem with your account" email names the right one.',
    needs: (has, ctx) => ctx.count > 0,
    because: [],
    always: 'Your email and the sites you signed up to',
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
      if (s.listedNote && listed) because.push('Sites that list your name');
      return { title: s.title, how: s.how, because };
    })
    .slice(0, 4);
}

module.exports = { buildScenarios };
