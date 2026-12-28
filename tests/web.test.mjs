import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {pack} from '../plugins/forkcue/src/core.mjs';
import {demo,exampleQuery,secondQuery} from '../bench/demo.mjs';

const html=readFileSync(new URL('../ForkCue.html',import.meta.url),'utf8');
// An in-memory DOM double exercises the local controller. No browser or network.
class Control {
  constructor(){this.children=[];this.textContent='';this.value='';this.dataset={};}
  append(...nodes){this.children.push(...nodes)}
  replaceChildren(...nodes){this.children=nodes;this.value=''}
  setAttribute(key,v){this[key]=v}
  focus(){}
  select(){}
}
function mount() {
  const fields=new Map([...html.matchAll(/\bid="([^"]+)"/g)].map(m=>[m[1],new Control()]));
  const get=id=>{assert.ok(fields.has(id),id);return fields.get(id)};
  const tabs=['kept','skipped','raw'].map(tab=>Object.assign(new Control(),{dataset:{tab}}));
  const document={getElementById:get,createElement:()=>new Control(),querySelectorAll:()=>tabs};
  const script=html.match(/<script>([\s\S]+?)<\/script>/)[1];
  const env={document,Option:Control,Blob,clearTimeout:()=>{},setTimeout:fn=>{fn();return 1}};
  runInNewContext(script,env,{timeout:4000});
  return {get,tabs};
}
test('standalone page boots with the same handoff as the CLI',()=>{
  const {get}=mount();
  assert.equal(get('raw').value,pack(demo(),{query:exampleQuery,budget:265}).prompt);
  get('ask2').onclick();
  assert.equal(get('raw').value,pack(demo(),{query:secondQuery,budget:265}).prompt);
  assert.equal(get('retain').textContent,'4 / 4');
  assert.match(html,/connect-src 'none'/);
  assert.ok(!html.includes('innerHTML'));
});
test('pin a skipped fragment, raise a budget warning and clear',()=>{
  const {get,tabs}=mount();
  tabs[1].onclick();
  const search=get('search');search.value='export.ts:52';search.oninput();
  const rows=get('feed').children;
  assert.equal(rows.length,1);
  const button=rows[0].children[0].children.at(-1);
  assert.equal(button.textContent,'固定');button.onclick();
  assert.match(get('raw').value,/export\.ts:52/);
  get('budget').value='106';get('budget').oninput();
  assert.equal(get('copy').disabled,true);
  assert.match(get('status').textContent,/预算/);
  get('clear').onclick();
  assert.equal(get('source').value,'');assert.equal(get('raw').value,'');
});
test('manual multi-chat selection cannot mix two chats',()=>{
  const {get}=mount();
  const chat=s=>({title:s,current_node:'r',mapping:{r:{parent:null,message:{
    author:{role:'user'},content:{content_type:'text',parts:[s]}}}}});
  get('source').value=JSON.stringify([chat('alpha'),chat('beta')]);
  get('source').oninput();
  assert.equal(get('chat').hidden,false);assert.equal(get('copy').disabled,true);
  get('chat').value='1';get('chat').onchange();
  assert.match(get('raw').value,/beta/);assert.doesNotMatch(get('raw').value,/alpha/);
});
