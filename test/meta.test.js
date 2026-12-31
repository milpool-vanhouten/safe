'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parse,header,summarize}=require('../scripts/meta');
const costHeader='\ufeff"Reporting starts","Reporting ends","Ad ID","Ad name","Amount spent (USD)","Link clicks"\r\n';
const first='120000000000000001', second='120000000000000002';
const d='2026-01-01', e='2026-01-02';
const line=[d,d,first,'"Example, A"','10.11',8].join(',');
const paid = parse(costHeader+line+'\n'+[e,e,first,'A','2.89',2].join(',')+'\n'+[d,d,second,'B','10.00',0].join(','),true);
const daily=(date,ad)=>[date,ad,10,4,1,3,3,2,1,2,1,0,0,0,1].join(',');
const events=parse([header.join(','),daily(d,first),daily(e,first)].join('\n'),false);
test('costs use total spend, calendar window and precise IDs even with zero conversions',()=>{
  const {total,ads}=summarize(paid,events,d,e);
  assert.equal(ads.length,2);
  assert.equal(ads[0].name,'Example, A');
  assert.equal(total.spend,2300);
  assert.equal(total.cpa,11.5);
  assert.equal(ads[0].cpa,6.5);
  assert.equal(ads[0].monitoring,2);
  assert.equal(ads[0].other,0);
  const legacyHeader = header.filter(column => column !== 'monitoring');
  const legacyRow = [d,first,10,4,1,3,3,2,1,2,1,1,0,0];
  assert.equal(parse(legacyHeader.join(',') + '\n' + legacyRow.join(','), false)[0].monitoring, 0);
  assert.equal(ads[0].cpr,13/6);
  assert.equal(ads[0].cpc,1.3);
  assert.equal(ads[1].cpa,null);
  assert.equal(ads[1].cpc,null);
  assert.equal(ads[1].cpr,null);
  assert.equal(summarize(paid,events,e,e).total.cpa,2.89);
});
test('a missing day suppresses incomplete costs and unmatched conversions get no paid credit',()=>{
  const {total,ads}=summarize(paid.slice(0,1),events.concat({...events[0],ad_id:'unattributed'}),d,e);
  assert.equal(total.cpr,null);
  assert.equal(total.cpa,null);
  assert.equal(total.reports,6);
  assert.equal(ads[1].signups,1);
  assert.equal(ads[1].cpa,null);
});
test('review data groups priorities and kinds of help, including exports before the pilot', () => {
  const rows = [[...header, 'review_counts'].join(','),
    daily(d,first) + ',"{""monitoring/plan"":1}"',
    daily(e,first) + ',"{""monitoring/together"":1}"',
  ].join('\n');
  const requests = parse(rows, false);
  const report = summarize(paid,requests,d,e);
  assert.deepEqual(report.total.reviews, {'monitoring/plan': 1, 'monitoring/together': 1});
  assert.equal(report.total.signups, 2);
  assert.deepEqual(summarize(paid,events,d,e).total.reviews, {});
  assert.throws(() => parse(rows.replace('monitoring/plan', 'other/plan'), false), /exceed signups/);
});
test('reject duplicates, ambiguous CSVs, imprecise IDs and contact exports',()=>{
  for(const bad of [line+'\n'+line, line.replace(first,'1.2E+17'),line.replace('10.11','-10'),line.replace('10.11','12.345'),line.replace(d,e)]){
    assert.throws(()=>parse(costHeader+bad,true));
  }
  assert.throws(()=>parse('email,score\na@example.com,54',false),/aggregate/);
  assert.throws(()=>parse(header.join(',')+'\n'+daily(d,first)+'\n'+daily(d,first),false),/Duplicate/);
});
