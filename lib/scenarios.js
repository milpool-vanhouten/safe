'use strict';

// Our own analysis layer: given the mix of details that leaked, what does that
// mix make possible? Each item lists the leaked details it depends on, so the
// visitor can see why it applies to them. These describe what could happen,
// not what has happened. Written in plain, short sentences on purpose.

const SCENARIOS = [
  {
    title: 'Logging in with old passwords',
    how: 'Criminals try breached passwords on banks, email and shopping sites. If you used the same password in two places, it can work.',
    needs: (has) => has('passwords'),
    because: ['passwords'],
  },
  {
    title: 'Opening credit in your name',
    how: 'A lender asks for your name, birthday, address and ID number. With those, someone else could apply for a loan or a credit card as you.',
    needs: (has) => has('govId') || (has('dob') && has('address')),
    because: ['govId', 'dob', 'address'],
  },
  {
    title: 'Taking over your phone number',
    how: 'With enough of your details, someone can ask your phone company to move your number to a new phone. Then the codes your bank texts you go to them.',
    needs: (has) => has('phone') && (has('dob') || has('address') || has('govId') || has('security')),
    because: ['phone', 'dob', 'address', 'govId', 'security'],
  },
  {
    title: 'Calls pretending to be your bank',
    how: 'The caller knows your name, your number and often your address, so they sound real. Your bank will never ask you to move money or read out a code.',
    needs: (has) => has('phone'),
    because: ['phone', 'address', 'financial'],
  },
  {
    title: 'Emails that quote an old password',
    how: 'An email shows a real password you once used and demands money. It is a bluff. Don\'t reply and don\'t pay; just change that password.',
    needs: (has) => has('passwords'),
    because: ['passwords'],
  },
  {
    title: 'Scams that use your home address',
    how: 'Your home address and your family\'s names make fake delivery notices and "your grandchild is in trouble" calls sound true.',
    needs: (has, ctx) => has('address') || ctx.listed,
    because: ['address'],
    listedNote: true,
  },
  {
    title: 'Fake emails from companies you use',
    how: 'Breach data shows which companies you have accounts with, so a fake "problem with your account" email can name the right one.',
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
