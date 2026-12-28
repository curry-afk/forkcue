import {demo,exampleQuery,secondQuery,asText} from './demo.mjs';
import {estimate,pack} from '../plugins/forkcue/src/core.mjs';

const user=text=>({role:'user',text});
const note=text=>({role:'assistant',text});
const tool=text=>({role:'tool',text});
const prose=[
  'I moved the hero image below the fold to reduce layout shifts on narrow displays.',
  'The product team asked about dark mode in exported screenshots and a larger font in the help drawer.',
  'The customer page reads locale preferences on first render. Changing tabs no longer clears them.',
  'Reviewers agreed that the footer could wait until the next release. We left the dark palette as it was.',
  'I reproduced the flicker in the menus. Setting a minimum height on the main panel fixed the jump.',
  'The example dataset contains a shop, two staff members and four products with optional tags.',
  'The bottom toolbar is wider on the tablet, with a separate group for navigation.',
  'The preview on the old device wraps after a long vendor name. I added one line of space.'
].map(note);
const logs=tool(Array.from({length:105},(_,i)=>'build '+i+' cache: warm, duration '+(i*37%71)+' ms, output ready').join('\n'));
const shop=[user('Build an offline inventory app.'),user('Keep the wire format compatible.'),...prose.slice(0,3),
  note('When syncing, a tombstone beats an older object. Conflict resolver lives in merge.ts.'),
  note('The warehouse importer encodes quantities as signed 64-bit grams. Column code is WT_G.'),
  ...prose.slice(3),user('Can we revisit a detail?')];
const deploy=[user('Prepare a staging cutover.'),user('@set region=west'),user('@pin Never send live notifications.'),
  tool('ERROR E409 on deploy: lease owned by old-worker.'),note('The rollback target is image bronze-24. Keep the existing volume.'),
  user('@set region=north'),logs,note('I updated the staging notes.'),user('Check the plan again.')];
const zh=[user('搭个文章管理工具。'),user('不要引入外部数据库。'),note('批量上传中的去重字段为 source_url，实现在 import.py。'),
  ...prose,note('导出功能的时间格式选用 ISO 8601。'),user('这两个问题都要看。')];
// Probes are verbatim facts from the message bodies, NEVER from the query itself.
// The last scenario intentionally uses a paraphrase with no lexical anchor.
const cases=[
  ['Orders / retries',demo(),exampleQuery,['必须兼容','retries=2','queue.ts:81','duplicate debit']],
  ['Orders / CSV',demo(),secondQuery,['必须兼容','retries=2','export.ts:52','BOM']],
  ['Prose / merge',shop,'Where is the conflict resolver for syncing?',['wire format','tombstone','merge.ts']],
  ['Prose / units',shop,'Which warehouse importer column represents quantities?',['wire format','WT_G','64-bit grams']],
  ['Deploy / rollback',deploy,'Check the rollback target and region.',['live notifications','region=north','bronze-24']],
  ['Deploy / lease',deploy,'Why did the lease fail on deploy?',['live notifications','region=north','old-worker']],
  ['中文 / 去重',zh,'批量上传如何去重？',['外部数据库','source_url','import.py']],
  ['Recent fact',zh,'导出时间格式是什么？',['ISO 8601']],
  ['No shared terms',[user('Revisit the report.'),note('The accountant wants heliotrope for the background in the monthly earnings statement, including the pages for subsidiaries and comparative tables.'),...prose,user('Proceed.')],
    'What shade did finance choose?',['heliotrope']]
];
function tail(text,budget) {
  const chars=Array.from(text);
  let lo=0,hi=chars.length;
  while(lo<hi) {
    const mid=Math.floor((lo+hi)/2);
    if(estimate(chars.slice(mid).join(''))<=budget) hi=mid; else lo=mid+1;
  }
  return chars.slice(lo).join('');
}
const budget=Number(process.argv.slice(2).find(arg=>arg!=='--json')??265);
const size=s=>Array.from(s).length;
const results=cases.map(([name,messages,query,probes])=>{
  const original=asText(messages);
  const result=pack(messages,{query,budget});
  const history=result.audit.filter(x=>x.retained).map(x=>x.text).join('\n');
  // Favor the baseline by charging it only for the question, with no header.
  const last=tail(original,budget-estimate(query));
  const match=text=>probes.filter(term=>text.includes(term)).length;
  return {case:name,charsIn:size(original)+size(query),charsOut:size(result.prompt),
    units:result.stats.output,tail:match(last),forkcue:match(history),probes:probes.length,
    skipped:result.stats.lost.length,missing:probes.filter(p=>!history.includes(p))};
});
const total=key=>results.reduce((sum,r)=>sum+r[key],0);
const summary={budget,cases:results.length,charsIn:total('charsIn'),charsOut:total('charsOut'),
  charReductionPct:Number((100-100*total('charsOut')/total('charsIn')).toFixed(1)),
  tail:total('tail'),forkcue:total('forkcue'),probes:total('probes'),priorityOmissions:total('skipped')};
if(process.argv.includes('--json')) console.log(JSON.stringify({results,summary},null,2));
else {
  console.table(results);
  console.log(summary);
  console.log('Synthetic visible text, repeated histories across different queries. Code points and literal matches only. No model, quota or answer-quality measurements.');
}
