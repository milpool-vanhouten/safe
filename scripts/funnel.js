'use strict';

// Local equivalent of safe_campaign_funnel. Never print contacts or scan results.
const fs = require('node:fs');
const path = require('node:path');
const campaigns = new Map();
const reviews = new Map();

for (const file of ['events', 'waitlist']) {
  const sourceFile = path.join(__dirname, '..', 'data', file + '.jsonl');
  if (!fs.existsSync(sourceFile)) continue;
  for (const line of fs.readFileSync(sourceFile, 'utf8').split('\n')) {
    if (!line) continue;
    const { source, campaign, creative, type, detail, interest, review_style } = JSON.parse(line);
    const label = [source || 'direct', campaign || '', creative || ''].join(' / ');
    if (!campaigns.has(label)) campaigns.set(label, {
      'Source / campaign / creative': label, views: 0, checks: 0, shown: 0,
      recovery: 0, removal: 0, monitoring: 0, other: 0, opens: 0, signups: 0,
      viaRecovery: 0, viaRemoval: 0, viaMonitoring: 0, viaOther: 0, viaBoth: 0,
      noChoice: 0, primaryOpens: 0, followupOpens: 0,
    });
    const row = campaigns.get(label);
    if (file === 'waitlist') {
      if (review_style) {
        if (!reviews.has(interest)) {
          reviews.set(interest, { priority: interest, plan: 0, together: 0, assisted: 0, unspecified: 0 });
        }
        reviews.get(interest)[review_style]++;
      }
      row.signups++;
      if (interest === 'recovery') row.viaRecovery++;
      if (interest === 'removal') row.viaRemoval++;
      if (interest === 'monitoring') row.viaMonitoring++;
      if (interest === 'other') row.viaOther++;
      if (interest === 'both') row.viaBoth++;
      if (interest === 'unspecified') row.noChoice++;
    } else if (type === 'view') row.views++;
    else if (type === 'scan') row.checks++;
    else if (type === 'survey_view') row.shown++;
    else if (type === 'survey_answer' && ['recovery', 'removal', 'monitoring', 'other'].includes(detail)) row[detail]++;
    else if (type === 'offer_click') {
      row.opens++;
      if (detail === 'primary') row.primaryOpens++;
      if (detail === 'followup') row.followupOpens++;
    }
  }
}
if (campaigns.size) console.table([...campaigns.values()]);
else console.log('No local visits or waitlist signups yet.');
if (reviews.size) {
  console.log('Preferred help by priority for current personal review requests');
  console.table([...reviews.values()]);
}
