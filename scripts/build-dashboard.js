'use strict';
const fs = require('node:fs');
const path = require('node:path');
const read = (file,encoding = 'utf8') => fs.readFileSync(path.join(__dirname,file), encoding);
const html = read('dashboard.html').replace('FONT_DATA', read('../public/assets/dm-sans.woff2','base64'))
  .replace('LOGO_DATA',read('../public/assets/mark.svg','base64'))
  .replace('/* META_MODULE */', () => read('meta.js'));
fs.writeFileSync(process.argv[2] || path.join(__dirname,'../../Watchful Cyber ad dashboard.html'), html);
