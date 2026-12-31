'use strict';

// Local review only. Leave email addresses and other signup fields out of the output.
const fs = require('node:fs');
const path = require('node:path');
const file = path.join(__dirname, '..', 'data', 'waitlist.jsonl');
const lines = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').split('\n') : [];
let count = 0;
for (const line of lines) {
  if (!line) continue;
  const { created_at, interest, review_style, source, campaign, creative, feedback } = JSON.parse(line);
  if (!feedback) continue;
  count++;
  console.log([created_at.slice(0, 10), interest, review_style, source, campaign, creative].filter(Boolean).join(' · '));
  console.log(JSON.stringify(feedback) + '\n');
}
if (!count) console.log('No written feedback from local signups yet.');
