'use strict';

// When the page is opened as a file preview rather than from the server, a
// relative address has nothing to resolve against, so point at the local server.
const SERVED = /^https?:$/.test(location.protocol);
const API = SERVED ? '' : 'http://localhost:4618';

// Which ad or link sent this visitor.
const params = new URLSearchParams(location.search);
const serviceReview = params.get('offer') === 'review';
const attribution = {
  source: params.get('utm_source') || (params.has('fbclid') ? 'facebook' : 'direct'),
  campaign: params.get('utm_campaign'),
  creative: params.get('utm_content'),
  ad_id: params.get('ad_id'),
  adset_id: params.get('adset_id'),
  campaign_id: params.get('campaign_id'),
  publisher: params.get('publisher'),
  placement: params.get('placement'),
};

const STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
const COLORS = { Low: '#218566', Medium: '#d88a1e', High: '#cf6022', 'Very high': '#b73925' };
const HOT = /password|social security|government|passport|national id|credit card|bank account|account balance|income|physical address|phone|dates? of birth|security question|maiden name/i;

const $ = (id) => document.getElementById(id);
const fmt = new Intl.NumberFormat('en-US');
const plural = (n, word, many) => `${fmt.format(n)} ${n === 1 ? word : many || word + 's'}`;
const nBreaches = (n) => plural(n, 'data breach', 'data breaches');

// Build elements with text only, so nothing from an outside database is ever
// treated as HTML.
function el(tag, props, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v === false || v == null) continue;
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) node.append(kid);
  return node;
}
const ext = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', text });

// Count a funnel step. No personal details are sent.
function track(type, detail) {
  fetch(API + '/api/event', {
    method: 'POST',
    keepalive: true,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ type, detail, ...attribution }),
  }).catch(() => {});
}

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(ns, 'use');
  use.setAttribute('href', 'assets/icons.svg#' + name);
  svg.append(use);
  return svg;
}

for (const s of STATES) $('state').append(el('option', { value: s, text: s }));
const menu = document.querySelector('.menu-button');
const homeTitle = document.title;
const preview = () => location.hash === '#sample';
let countedLanding = false;
function countLanding() {
  if (!countedLanding) track('view');
  countedLanding = true;
}
if (!preview()) countLanding();

let currentOffer;
function clearReport() {
  if ($('waitlist').open) $('waitlist').close();
  currentOffer = null;
  $('inviteForm').reset();
  $('results').replaceChildren();
}

function toggleMenu(open) {
  menu.setAttribute('aria-expanded', String(open));
}
menu.addEventListener('click', () => toggleMenu(menu.getAttribute('aria-expanded') !== 'true'));
document.addEventListener('click', e => {
  if (!menu.contains(e.target)) toggleMenu(false);
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && menu.getAttribute('aria-expanded') === 'true') {
    toggleMenu(false);
    menu.focus();
  }
});

function show(id) {
  if (id === 'intro') countLanding();
  for (const name of ['intro', 'loading', 'results']) $(name).hidden = name !== id;
  $('navigation').hidden = id !== 'intro';
  $('restart').hidden = id !== 'results';
  $('restart').querySelector('span').textContent = preview() ? 'Back to check' : 'New check';
  document.title = id === 'intro' ? homeTitle :
    (id === 'loading' ? 'Checking email' : preview() ? 'Sample report' : 'Your report') + ' | Watchful Cyber';
  window.scrollTo({ top: 0, behavior: 'instant' });
  if (id !== 'intro') $(id === 'loading' ? 'loading' : 'report-title').focus({ preventScroll: true });
}

function togglePerson(open) {
  $('person').disabled = $('person').hidden = !open;
  $('addName').setAttribute('aria-expanded', String(open));
  $('addName').textContent = open ? 'Remove name search' : 'Add a name search';
}
$('addName').addEventListener('click', () => {
  togglePerson($('person').hidden);
  if (!$('person').hidden) $('first').focus();
});

function clearError() {
  $('formError').hidden = true;
  for (const field of $('form').querySelectorAll('[aria-invalid]')) field.removeAttribute('aria-invalid');
}
$('form').addEventListener('input', clearError);
$('addName').addEventListener('click', clearError);

function error(message, field) {
  $('formError').textContent = message;
  $('formError').hidden = false;
  if (field) field.setAttribute('aria-invalid', 'true');
  (field || $('email')).focus();
}

function reset(addName = false) {
  const keepEmail = addName || preview();
  if (preview()) history.replaceState(null, '', location.pathname + location.search);
  if (!keepEmail) {
    $('form').reset();
    togglePerson(false);
  }
  if (addName) togglePerson(true);
  clearReport();
  show('intro');
  (addName ? $('first') : $('email')).focus({ preventScroll: true });
}
$('restart').addEventListener('click', () => reset());

$('form').addEventListener('submit', async e => {
  e.preventDefault();
  clearError();
  const body = Object.fromEntries(new FormData(e.target));
  body.email = body.email.trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.email)) {
    return error('Enter a complete email address, like you@example.com.', $('email'));
  }
  if (!$('person').disabled) {
    for (const field of [$('first'), $('last')]) {
      if (!field.value.trim()) return error('Enter both names or remove the name search.', field);
    }
  }
  Object.assign(body, attribution);
  track('scan_start');
  show('loading');
  try {
    const res = await fetch(API + '/api/scan', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.summary) {
      track('scan_error');
      show('intro');
      return error(data.error || 'We couldn’t finish the check. Please try again in a minute.');
    }
    render(data, body);
    show('results');
    track('report_view');
  } catch {
    track('scan_error');
    show('intro');
    error(SERVED ? 'We couldn’t complete the check. Check your connection and try again.'
      : 'Open http://localhost:4618 in your browser to run the check.');
  }
});

$('form').querySelector('[type=submit]').disabled = false;

// Fictional data only. Opening the sample never submits the form.
function sampleReport() {
  const breaches = [
    { name: 'Paper & Pine', year: 2025, data: ['Passwords', 'Email addresses', 'Names'],
      details: 'This online shop reported a breach of its customer database. It stored passwords with weak protection.' },
    { name: 'Sunset Travel', year: 2023, data: ['Phone numbers', 'Email addresses'] },
    { name: 'Clover Notes', year: 2021, data: ['Email addresses', 'Names'] },
  ];
  const summary = {
    count: 3, passwords: { plaintext: 0, easyToCrack: 1 },
    sensitive: [{ key: 'passwords', label: 'Passwords', count: 1 }, { key: 'phone', label: 'Phone numbers', count: 1 }],
    dataTypes: [{ name: 'Email addresses', count: 3 }, { name: 'Names', count: 2 }],
  };
  return {
    breaches, summary, brokers: [], checks: { breachDatabases: 2 },
    score: { value: 52, label: 'Medium', reasons: [
      'Three breaches include this address.', 'One involved weak password protection.',
      'One included phone numbers.', 'The most recent breach was in 2025.',
    ] },
    scenarios: [
      { title: 'Unexpected sign-in alerts', how: 'If you get a sign-in alert you didn’t expect, open the app directly and review your account activity.' },
      { title: 'Calls asking for a code', how: 'Hang up and call the company using a number you already trust.' },
    ],
  };
}

function renderPreview() {
  const { breaches, summary, score } = sampleReport();
  $('preview-content').replaceChildren(
    el('div', { class: 'preview-summary' },
      el('div', null,
        el('strong', { text: nBreaches(summary.count) + ' found' }),
        el('span', { text: score.label + ' exposure' })),
      exposureDial(score)),
    el('ul', { class: 'preview-rows' }, breaches.map(breach =>
      el('li', null,
        el('strong', { text: breach.name }), el('span', { text: breach.year }),
        el('p', { text: breach.data.join(' · ') })))));
}
renderPreview();

function openSample() {
  render(sampleReport(), {}, true);
  show('results');
}
for (const link of document.querySelectorAll('[data-sample]')) {
  link.addEventListener('click', () => { location.hash = 'sample'; });
}
window.addEventListener('hashchange', e => {
  if (preview()) openSample();
  else if (new URL(e.oldURL).hash === '#sample') {
    clearReport();
    show('intro');
    $('email').focus({ preventScroll: true });
  }
});

// Rank actions using the data categories reported for each breach. These are
// record-set descriptions, not a claim that any particular field was stolen.
const identityFields = /passport|government|national id|dates? of birth|physical address/i;
const risks = [
  {
    kind: 'ssn', matches: /social security|\bssn\b/i, label: 'Tax refund fraud',
    consequence: 'Someone with your Social Security number could file a tax return in your name and claim a refund.',
    action: 'If your Social Security number was exposed, consider a credit freeze and an Identity Protection PIN.',
  },
  {
    kind: 'password', matches: /password/i, label: 'Account takeover',
    consequence: 'This breach involved passwords. If you used the same one for email, a thief who gets it could lock you out of your inbox and reset your other passwords.',
    action: 'Replace any reused password today. Start with your email and turn on two-step verification.',
  },
  {
    kind: 'payment', matches: /credit card|bank account|financial detail|debit card/i, label: 'Payment fraud',
    consequence: 'Stolen payment details could lead to unauthorized charges or withdrawals.',
    action: 'Review recent transactions. Report unfamiliar charges directly to your bank or card issuer.',
  },
  {
    kind: 'identity', matches: identityFields, label: 'Identity theft',
    consequence: 'A criminal could combine personal details from this breach with other records to impersonate you or apply for a loan.',
    action: 'Review your credit reports for accounts you don’t recognize. Consider a free credit freeze.',
  },
  {
    kind: 'phone', matches: /phone/i, label: 'Phone scams',
    consequence: 'A caller who knows your name and where you shop could sound convincing while pretending to investigate a fraudulent charge.',
    action: 'If someone asks for a sign-in code, hang up. Call the company using a number you trust.',
  },
];
const generalRisk = {
  label: 'Phishing',
  consequence: 'Scammers could use the company’s name to make a fake account warning look real.',
  action: 'Open the official app or website directly to check an unexpected warning.',
};
function reviewOrder(breaches) {
  const weak = item => ['plaintext', 'easytocrack'].includes(item.breach.passwordRisk);
  return breaches.map(breach => {
    const rank = risks.findIndex(r => breach.data.some(t => r.matches.test(t)));
    return { breach, risk: risks[rank] || generalRisk, rank: rank < 0 ? risks.length : rank };
  }).sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.risk.kind !== 'password') return 0;
    return Number(weak(b)) - Number(weak(a));
  });
}

function breachRisk(breaches, risk) {
  const named = breaches.filter(b => b.name && b.name.length <= 28 && b.name !== 'Unknown');
  const phones = named.filter(b => b.data.some(t => /phone number/i.test(t)));
  const names = named.find(b => b.data.some(t => /^(?:full )?names?$/i.test(t)) && phones.some(other => other.name !== b.name));
  const phone = names && phones.find(b => b.name !== names.name);
  const example = phone
    ? 'Your email could link a name from ' + names.name + ' to a phone number from ' + phone.name + '.'
    : breaches.length > 1
      ? 'The same email address can tie details from separate leaks together.'
      : 'Even an old record can be combined with information from public listings.';
  let headline = 'A familiar name can make a scam convincing.';
  let consequence = 'A scammer could use those details to trick you into sharing a sign-in code.';
  if (risk.kind === 'ssn') {
    headline = 'A thief could file taxes in your name.';
    consequence = 'With your Social Security number, someone could claim a fraudulent tax refund before you file.';
  } else if (phone || breaches.some(b => b.data.some(t => identityFields.test(t)))) {
    headline = 'A thief could take out a loan in your name.';
    consequence = 'With enough details, a thief could pose as you.';
  } else if (risk.kind === 'password') {
    headline = 'One reused password could cost you your inbox.';
    consequence = 'With access to your email, a thief could reset passwords on other accounts and lock you out.';
  } else if (risk.kind === 'payment') {
    headline = 'A thief could spend money from your account.';
    consequence = risk.consequence;
  }
  return el('section', { class: 'breach-risk' },
    el('h2', { text: headline }),
    el('p', { text: 'Criminals buy stolen records in bulk. ' + example + ' ' + consequence }));
}

function render(data, input, sample = false) {
  clearReport();
  const { summary, score, breaches, brokers, scenarios, publicProfile, checks } = data;
  const exposed = summary.count > 0;
  const partial = checks.breachDatabases === 1;
  const title = exposed ? nBreaches(summary.count) + ' found' :
    partial ? 'No matches in a partial check' : 'No known breaches found';
  const ordered = reviewOrder(breaches);
  const header = el('header', { class: 'report-header' },
    el('div', null,
      el('div', { class: 'eyebrow' }, icon(sample ? 'document' : 'mail'),
        sample ? 'Sample report · Fictional data' : input.email),
      el('h1', { id: 'report-title', tabindex: '-1', text: title }),
      !exposed && el('p', { text: 'We didn’t find your email in the records we checked. Some breaches go unreported or take time to appear.' })
    ),
    exposed && scoreDial(score)
  );
  const findings = el('div', { class: 'stack' });
  const details = el('div', { class: 'stack' });
  if (exposed) {
    findings.append(breachCard(ordered, summary.count));
    details.append(exposureCard(summary, score));
  } else {
    findings.append(el('section', { class: 'panel' },
      el('h2', { class: 'more' }, icon('shield'), 'What we checked'),
      el('p', { text: 'We searched known breach records for the exact email address you entered.' }),
      el('p', { text: 'If you have another email address, check that one separately. Each has its own breach history.' }),
      el('button', { type: 'button', class: 'text-link plain', onclick: () => reset() }, 'Check another address', icon('arrow'))
    ));
  }
  if (publicProfile) findings.append(profileCard(publicProfile));
  if (scenarios.length) details.append(scenarioCard(scenarios));
  if (!sample) {
    (exposed ? findings : details).append(sitesCard(brokers, input));
    details.append(passwordCard());
  }

  const root = $('results');
  root.replaceChildren(header);
  if (partial) root.append(el('p', { class: 'notice' }, icon('info'),
    'Part of the check was unavailable. Your report may be incomplete. Try again later for a fuller check.'));
  const offer = reportOffer(input.email, sample, summary.count);
  const brief = el('div', { class: 'brief' }, exposed && breachRisk(breaches, ordered[0].risk), offer.panel);
  const detailGrid = el('div', { class: 'report-grid' }, findings, details);
  if (exposed) root.append(brief, detailGrid, offer.followup);
  else root.append(detailGrid, brief);
  root.append(el('div', { class: 'end' },
    el('button', { class: 'plain text-link', type: 'button', onclick: () => reset() },
      sample ? 'Check my email' : 'Check another email', icon('arrow'))
  ));
}

function exposureDial(score) {
  const dial = el('div', { class: 'dial' }, el('strong', { text: String(score.value) }), 'of 100');
  dial.style.setProperty('--portion', score.value + '%');
  dial.style.setProperty('--tone', COLORS[score.label]);
  return dial;
}

function scoreDial(score) {
  return el('div', { class: 'score' }, exposureDial(score), el('div', null,
    el('strong', { text: score.label + ' exposure' }),
    el('a', { href: '#score-details', text: 'How we score this', onclick: e => {
      e.preventDefault();
      const details = $('score-details');
      details.open = true;
      details.querySelector('summary').focus({ preventScroll: true });
      details.scrollIntoView({ block: 'center' });
    } })
  ));
}

function chips(items) {
  return el('ul', { class: 'chips' }, items.map(item => {
    const label = item.label || item.name || item;
    return el('li', { class: item.key || HOT.test(label) ? 'hot' : '' },
      label, item.count && el('b', { text: fmt.format(item.count) }));
  }));
}

function breachCard(ordered, total) {
  const rows = ordered.map(({ breach, risk }, i) =>
    el('details', { class: 'record', open: i === 0 ? '' : false },
      el('summary', null,
        el('span', null, breach.name,
          el('span', { class: 'risk-label' }, icon('alert'), 'Risk of ' + risk.label.toLowerCase())),
        el('small', { text: breach.year || 'Year unknown' })),
      el('div', { class: 'record-risk' },
        el('p', { text: risk.consequence }),
        el('p', null, el('strong', { text: risk.action }))),
      breach.data.length ? chips(breach.data) : el('p', { class: 'fine', text: 'The record doesn’t specify which details were involved.' }),
      (breach.records || breach.details) && el('details', { class: 'source-notes' },
        el('summary', { text: 'Breach details' }),
        breach.records ? el('p', { class: 'fine', text: plural(breach.records, 'record') + ' in this breach' }) : null,
        breach.details && el('p', { text: breach.details })))
  );
  const list = el('div', { class: 'breaches' }, rows.slice(0, 4));
  const panel = el('section', { class: 'panel breach-list' },
    el('h2', { text: total === 1 ? 'What this breach puts at risk' : 'What’s at risk in each breach' }),
    el('p', { class: 'fine', text: total === 1 ? 'Your email matched this breach.' :
      'Your email matched these breaches. We’ve put the most sensitive ones first.' }), list);
  if (rows.length > 4) {
    panel.append(el('button', { type: 'button', class: 'plain text-link', text: 'Show all ' + rows.length + ' records',
      onclick: e => {
        list.append(...rows.slice(4));
        e.currentTarget.remove();
        rows[4].querySelector('summary').focus();
      } }));
  }
  if (total > rows.length) panel.append(el('p', { class: 'fine', text: 'Showing the latest ' + rows.length + ' of ' + fmt.format(total) + ' records.' }));
  return panel;
}

function exposureCard(summary, score) {
  const fields = [...summary.sensitive, ...summary.dataTypes.filter(t => !HOT.test(t.name))];
  const weak = summary.passwords.plaintext + summary.passwords.easyToCrack;
  return el('section', { class: 'panel' },
    el('h2', { text: 'What may have been exposed' }),
    fields.length ? [
      el('p', { text: 'These categories apply to the breaches as a whole. Your own record may have contained fewer details.' }),
      chips(fields),
      el('p', { class: 'fine', text: 'Counts show how many breaches included each category, when known.' }),
    ] : el('p', { text: 'The records name the affected services but give no further details.' }),
    weak > 0 && el('p', { text: plural(weak, 'breach', 'breaches') + ' involved passwords with weak or no protection.' }),
    el('details', { id: 'score-details' },
      el('summary', { text: 'About your exposure score' }),
      el('p', { text: 'Watchful Cyber scores exposure from 0 to 100 based on how many breaches we found, how recent they were and what information they involved. The score doesn’t predict the chance of fraud.' }),
      el('ul', { class: 'list' }, score.reasons.map(text => el('li', { text }))))
  );
}

function scenarioCard(scenarios) {
  return el('details', { class: 'panel' },
    el('summary', { text: 'What to watch for' }),
    scenarios.map(s => el('div', { class: 'scenario' },
      el('h3', { text: s.title }), el('p', { text: s.how }),
      s.because?.length > 0 && el('p', { class: 'fine', text: s.because.join(' · ') })))
  );
}

function reportOffer(email, sample, breachCount) {
  const exposed = breachCount > 0;
  const panel = el('section', { class: 'plus-offer', 'aria-labelledby': 'prompt' });
  const followup = el('section', { class: 'plus-offer followup', 'aria-labelledby': 'followup-title' });
  const choices = ['recovery', 'removal', 'monitoring'];
  if (!sample) {
    for (let index = choices.length - 1; index > 0; index--) {
      const other = Math.floor(Math.random() * (index + 1));
      [choices[index], choices[other]] = [choices[other], choices[index]];
    }
  }
  let selected = null;
  let reviewStyle = null;
  let answered = false;
  let opened = false;
  const entryPoints = new Set();
  function open(placement) {
    if (!sample && !entryPoints.has(placement)) {
      entryPoints.add(placement);
      track('offer_click', placement);
    }
    openInvite({ email, sample, choices, selected, reviewStyle,
      chooseStyle(style) {
        reviewStyle = style;
      },
      select(choice) {
        selected = choice;
        if (!sample && !answered && choice) {
          track('survey_answer', choice);
          answered = true;
        }
      },
      onJoined() {
        panel.replaceChildren(
          el('div', { class: 'joined' }, icon('tick'), el('div', null,
            el('h2', { id: 'prompt', tabindex: '-1', text: 'You’re on the Plus waitlist' }),
            el('p', { text: 'We’ll email you when access opens.' }))));
        followup.hidden = true;
      }
    });
    if (!sample && !opened) track('survey_view');
    opened = true;
  }
  const productLabel = () => el('div', { class: 'product' },
    el('img', { src: 'assets/mark.svg', alt: '', width: 23, height: 23 }), 'Watchful Plus');
  const inviteButton = (placement, label) => el('button', {
    type: 'button', class: 'button primary', 'data-placement': placement, 'aria-haspopup': 'dialog',
    onclick: () => open(placement),
  }, label, icon('arrow'));
  const action = serviceReview ? 'Personalize my review' : 'Request my review';
  panel.append(
    productLabel(),
    el('h2', { id: 'prompt', text: exposed ? 'A personalized security plan' : 'Stay ahead of the next breach' }),
    el('ul', null,
      el('li', null, icon('tick'), serviceReview
        ? 'Choose your first three steps in a one-on-one review.'
        : 'Review your risks with us one-on-one.'),
      el('li', null, icon('tick'), 'Get help securing accounts and removing public listings.'),
      el('li', null, icon('tick'), 'Set up ongoing monitoring for new breaches.')),
    inviteButton('primary', action));
  followup.append(
    productLabel(),
    el('h2', { id: 'followup-title' }, breachCount === 1
      ? 'What should you do after this breach?'
      : [fmt.format(breachCount) + ' breaches. ', el('span', { text: 'One clear plan.' })]),
    el('p', { text: serviceReview
      ? 'We’ll tailor your one-on-one review to your priorities, from securing accounts to setting up ongoing monitoring for new breaches. We’ll follow up by email.'
      : 'In a one-on-one review, we’ll help you decide which accounts to secure first and set up ongoing monitoring for new breaches.' }),
    inviteButton('followup', action));
  return { panel, followup };
}

const dialog = $('waitlist');
const inviteEmail = $('inviteEmail');
const inviteFeedback = $('inviteFeedback');
const plusOverview = 'We’ll review your case one-on-one and recommend services based on your risk level. We can help you secure your accounts, remove public listings, and set up ongoing monitoring for new breaches.';
if (serviceReview) {
  $('plusFaq').textContent = 'Watchful Plus is a one-on-one review of your online security. We’ll help you choose three steps, such as securing an account or setting up ongoing breach monitoring, and follow up by email. Choose “Personalize my review” in your report to explore it.';
  dialog.classList.add('review');
  $('priorityQuestion').hidden = true;
  inviteFeedback.placeholder = 'What have you tried so far? Where did you get stuck?';
}
function updateFeedbackCount() {
  $('feedbackCount').textContent = inviteFeedback.value.length + ' / ' + inviteFeedback.maxLength;
}
inviteFeedback.addEventListener('input', updateFeedbackCount);

function resetInviteError() {
  inviteEmail.removeAttribute('aria-invalid');
  $('inviteError').hidden = true;
}

const reviewTopics = {
  recovery: {
    icon: 'shield', label: 'Secure my accounts',
    description: 'We’ll start with the accounts you’re most concerned about.',
    plan: 'A list of accounts to check, in order of priority.',
    together: 'A walkthrough of the settings on your first account.',
    assisted: 'Help organizing recovery steps and tracking what’s left.',
  },
  removal: {
    icon: 'unlist', label: 'Remove my personal information',
    description: 'We’ll focus on the sites that list your personal details.',
    plan: 'A list of sites to contact and links to their removal forms.',
    together: 'A walkthrough of your first removal request.',
    assisted: 'Help preparing removal requests and tracking replies.',
  },
  monitoring: {
    icon: 'clock', label: 'Ongoing monitoring',
    description: 'We’ll start with the email addresses you want to keep an eye on.',
    plan: 'Instructions for setting up breach alerts yourself.',
    together: 'Help setting up alerts and understanding what they mean.',
    assisted: 'Help reviewing new alerts and deciding when to act.',
  },
  other: {
    icon: 'user', label: 'Something else',
    description: 'You can describe your situation in your own words on the next screen.',
    plan: 'A short list of steps you can take on your own.',
    together: 'We’ll walk you through the first step together.',
    assisted: 'Help with the parts you’d prefer to hand off.',
  },
};
const reviewStyles = {
  plan: { label: 'Give me a plan', icon: 'document' },
  together: { label: 'Walk me through it', icon: 'family' },
  assisted: { label: 'Handle what you can for me', icon: 'archive' },
};

function reviewChoice(label, symbol, description, selected, choose) {
  return el('button', {
    type: 'button', class: 'review-choice', 'aria-pressed': String(selected), onclick: choose,
  }, icon(symbol), el('span', null, el('strong', { text: label }),
    description && el('span', { text: description })), icon(selected ? 'tick' : 'arrow'));
}

function showReviewStep(offer, step) {
  const choices = $('reviewChoices');
  const topic = reviewTopics[offer.selected];
  const invitation = step === 3;
  $('reviewProgress').hidden = false;
  $('reviewStep').textContent = 'Step ' + step + ' of 3';
  $('reviewMeter').value = step;
  $('reviewBack').hidden = step === 1;
  $('reviewBack').onclick = () => showReviewStep(offer, invitation && !topic ? 1 : step - 1);
  $('inviteTiming').hidden = !invitation;
  $('inviteForm').hidden = !invitation;
  $('returnReport').hidden = !invitation;
  choices.hidden = invitation;
  choices.replaceChildren();
  if (step === 1) {
    $('inviteTitle').textContent = 'What’s your first priority?';
    $('inviteDescription').textContent = plusOverview;
    const topics = [...offer.choices, 'other'];
    for (const id of topics) {
      const option = reviewTopics[id];
      choices.append(reviewChoice(option.label, option.icon, null, offer.selected === id, () => {
        if (offer.selected !== id) {
          offer.reviewStyle = null;
          offer.chooseStyle(null);
        }
        offer.selected = id;
        offer.select(id);
        showReviewStep(offer, 2);
      }));
    }
    choices.append(el('button', {
      type: 'button', class: 'plain text-link',
      onclick: () => {
        offer.selected = offer.reviewStyle = null;
        offer.select(null);
        offer.chooseStyle(null);
        showReviewStep(offer, 3);
      },
    }, 'Go straight to the invitation'));
  } else if (step === 2) {
    $('inviteTitle').textContent = 'How would you like us to help?';
    $('inviteDescription').textContent = topic.description;
    const chooseStyle = id => {
      offer.reviewStyle = id;
      offer.chooseStyle(id);
      showReviewStep(offer, 3);
    };
    for (const [id, style] of Object.entries(reviewStyles)) {
      choices.append(reviewChoice(style.label, style.icon, topic[id], offer.reviewStyle === id, () => chooseStyle(id)));
    }
    choices.append(el('button', {
      type: 'button', class: 'plain text-link', onclick: () => chooseStyle(null),
    }, 'I’m not sure yet'));
  } else {
    $('inviteTitle').textContent = 'Request your invitation';
    const description = $('inviteDescription');
    description.replaceChildren('Join the waitlist for a one-on-one security review.');
    if (topic && offer.reviewStyle) {
      description.append(el('span', { class: 'review-summary' }, icon(topic.icon),
        el('span', null, el('strong', { text: reviewStyles[offer.reviewStyle].label }), topic[offer.reviewStyle])));
    } else if (topic) {
      description.append(el('span', { class: 'review-summary' }, icon(topic.icon),
        el('strong', { text: topic.label })));
    }
  }
  if (dialog.open) {
    dialog.scrollTop = 0;
    $('inviteTitle').focus({ preventScroll: true });
  }
}

function openInvite(offer) {
  currentOffer = offer;
  $('inviteTiming').hidden = $('inviteForm').hidden = false;
  $('sampleNote').hidden = !offer.sample;
  inviteEmail.value = offer.sample ? 'alex@example.com' : offer.email;
  inviteFeedback.value = '';
  updateFeedbackCount();
  if (serviceReview) {
    resetInviteError();
    setBusy(false);
    showReviewStep(offer, 1);
    dialog.showModal();
    dialog.scrollTop = 0;
    return;
  }
  $('inviteTitle').textContent = 'Request access to Plus';
  $('inviteDescription').textContent = plusOverview;
  const priorities = {
    recovery: { label: 'Secure accounts', icon: 'shield' },
    removal: { label: 'Remove listings', icon: 'unlist' },
    monitoring: { label: 'Ongoing monitoring', icon: 'clock' },
  };
  const options = $('priorities');
  options.replaceChildren(...offer.choices.map(id => el('button', {
    type: 'button', class: 'pick', 'data-choice': id, 'aria-pressed': String(id === offer.selected),
    onclick: () => {
      offer.selected = offer.selected === id ? null : id;
      for (const button of options.children) button.setAttribute('aria-pressed', String(button.dataset.choice === offer.selected));
      offer.select(offer.selected);
    },
  }, icon(priorities[id].icon), priorities[id].label)));
  resetInviteError();
  setBusy(false);
  dialog.showModal();
  dialog.scrollTop = 0;
}

function setBusy(busy) {
  $('join').disabled = inviteEmail.disabled = inviteFeedback.disabled = $('priorityQuestion').disabled = busy;
  $('reviewBack').disabled = busy;
  $('join').querySelector('span').textContent = busy ? 'Joining…' : 'Request my invitation';
}

function closeInvite() {
  dialog.close();
}

dialog.addEventListener('close', () => {
  if (dialog.open) return;
  inviteEmail.value = '';
  inviteFeedback.value = '';
  if (document.querySelector('.joined')) $('prompt').focus();
});
$('dismiss').addEventListener('click', closeInvite);
$('returnReport').addEventListener('click', closeInvite);
dialog.addEventListener('click', event => {
  if (event.target !== dialog) return;
  const box = dialog.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) closeInvite();
});
inviteEmail.addEventListener('input', resetInviteError);
$('inviteForm').addEventListener('submit', async event => {
  event.preventDefault();
  const offer = currentOffer;
  if (!offer || $('join').disabled) return;
  resetInviteError();
  const email = inviteEmail.value.trim();
  if (!inviteEmail.validity.valid || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    inviteEmail.setAttribute('aria-invalid', 'true');
    $('inviteError').textContent = 'Enter your email address, like you@example.com.';
    $('inviteError').hidden = false;
    inviteEmail.focus();
    return;
  }
  setBusy(true);
  try {
    if (!offer.sample) {
      const response = await fetch(API + '/api/waitlist', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          email, interest: offer.selected || 'unspecified', feedback: inviteFeedback.value.trim() || undefined,
          review_style: serviceReview ? offer.reviewStyle || 'unspecified' : undefined,
          consent: true, ...attribution,
        }),
        signal: AbortSignal.timeout(12000),
      });
      const data = await response.json().catch(() => ({}));
      if (currentOffer !== offer) return;
      if (!response.ok || data.ok !== true) {
        $('inviteError').textContent = data.error || 'We couldn’t save your spot. Please try again.';
        $('inviteError').hidden = false;
        return;
      }
    }
    if (currentOffer !== offer) return;
    if (!offer.sample) offer.onJoined();
    $('reviewProgress').hidden = true;
    if (serviceReview) $('returnReport').hidden = false;
    $('inviteTitle').textContent = offer.sample ? 'Sample signup complete' : 'You’re on the waitlist';
    $('inviteDescription').textContent = offer.sample
      ? 'When you join from your own report, we’ll email you as soon as Plus opens.'
      : 'We’ll email you when Watchful Plus opens. You can keep reading your report now.';
    $('inviteForm').hidden = $('inviteTiming').hidden = true;
    inviteEmail.value = '';
    inviteFeedback.value = '';
    if (dialog.open) $('inviteTitle').focus();
  } catch {
    if (currentOffer !== offer) return;
    $('inviteError').textContent = 'We couldn’t confirm your signup. Check your connection and try again.';
    $('inviteError').hidden = false;
  } finally {
    if (currentOffer === offer) setBusy(false);
  }
});

if (preview()) {
  openSample();
  if (serviceReview && params.get('intake') === '1') {
    document.querySelector('[data-placement="primary"]').click();
  }
}

// Runs entirely in the browser. The password is hashed here and only the first
// five characters of the hash are sent to Have I Been Pwned, which returns
// every stolen-password hash starting with them; the match is done locally.
async function timesSeen(password) {
  const buf = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(password));
  const hex = [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
  const res = await fetch('https://api.pwnedpasswords.com/range/' + hex.slice(0, 5));
  if (!res.ok) throw new Error('lookup failed');
  const line = (await res.text()).split('\n').find((l) => l.startsWith(hex.slice(5)));
  return line ? parseInt(line.split(':')[1], 10) : 0;
}

function passwordCard() {
  const input = el('input', { type: 'password', autocomplete: 'off', required: '', 'aria-label': 'Password to check', placeholder: 'Enter a password' });
  const button = el('button', { class: 'button primary', type: 'submit', text: 'Check' });
  const out = el('p', { role: 'status', hidden: '' });
  const form = el('form', { class: 'inline-form' }, input, button);
  form.addEventListener('submit', async e => {
    e.preventDefault();
    const pw = input.value;
    input.value = '';
    out.hidden = true;
    input.disabled = button.disabled = true;
    button.textContent = 'Checking…';
    try {
      const n = await timesSeen(pw);
      out.className = n ? 'error' : 'success';
      out.textContent = n
        ? 'This password appears ' + plural(n, 'time') + ' in breach records. Change it wherever you use it.'
        : 'No match in this database. Use a unique password for every account.';
      track('password_check');
    } catch {
      out.className = 'error';
      out.textContent = 'The password check didn’t finish. Please try again later.';
    } finally {
      out.hidden = false;
      input.disabled = button.disabled = false;
      button.textContent = 'Check';
    }
  });
  return el('details', { class: 'panel' },
    el('summary', null, el('span', { class: 'more' }, icon('lock'), 'Check a password')),
    el('p', { text: 'Optional. Your browser sends only the first five characters of a password hash to a breach database. Your password stays on this device.' }),
    form, out);
}

function sitesCard(brokers, input) {
  const matches = brokers.some(b => b.live?.count);
  const panel = el('details', { class: 'panel', open: matches ? '' : false },
    el('summary', null, el('span', { class: 'more' }, icon('user'),
      brokers.length ? 'People search · ' + plural(brokers.length, 'site') : 'People-search sites')));
  if (!brokers.length) {
    panel.append(
      el('p', { text: input.firstName ? 'We couldn’t look up that name. Check the spelling and try again.'
        : 'Add a name to look for public address and phone listings on U.S. websites.' }),
      el('button', { type: 'button', class: 'plain text-link', onclick: () => reset(true) }, 'Add a name search', icon('arrow')));
    return panel;
  }
  const name = [input.firstName, input.lastName].join(' ') + (input.state ? ', ' + input.state : '');
  const order = b => b.live ? (b.live.count ? 0 : 2) : 1;
  const sorted = brokers.slice().sort((a, b) => order(a) - order(b));
  panel.append(
    el('p', null, 'Results for ', el('strong', { text: name }), '. Counts include anyone with that name. Confirm the listing is yours before you opt out.'),
    el('ul', { class: 'sites' }, sorted.map(b => {
      const status = !b.live ? 'Manual search needed' : !b.live.count ? 'No name matches found' :
        b.live.atLeast ? fmt.format(b.live.count) + '+ name matches' : plural(b.live.count, 'name match', 'name matches');
      return el('li', null, el('div', null, el('strong', { text: b.name }), el('small', { text: status })),
        el('div', null, ext(b.searchUrl, 'Search'), ext(b.optOutUrl, 'Opt out')));
    })));
  return panel;
}

function profileCard(p) {
  const facts = [p.location, [p.jobTitle, p.company].filter(Boolean).join(', '), ...p.accounts.map(a => a.label)].filter(Boolean);
  return el('section', { class: 'panel' },
    el('h2', { text: 'Public profile found' }),
    el('p', { text: 'This profile is linked to your email. Review which details you want to share publicly.' }),
    el('div', { class: 'profile' },
      p.avatarUrl && el('img', { src: p.avatarUrl + '?s=128&d=mp', alt: '', width: 60, height: 60, referrerpolicy: 'no-referrer' }),
      el('div', null, el('strong', { text: p.displayName || 'Public profile' }),
        el('span', { text: facts.join(' · ') }),
        p.profileUrl && ext(p.profileUrl, 'View profile'))));
}
