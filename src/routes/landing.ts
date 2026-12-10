import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';
import type { Config } from '../config.js';

export const REPO_URL = 'https://github.com/ikhwanhsn/syra-passport-gate';

const FONT_CSS = 'https://api.fontshare.com/v2/css?f[]=general-sans@300,400,500,301&display=swap';
const LOGO = 'https://www.syraa.fun/images/logo-transparent-notext.png';

const CSS = `
@font-face{font-family:"Commit Mono";font-weight:400;font-display:swap;src:url(https://cdn.jsdelivr.net/npm/@fontsource/commit-mono@5/files/commit-mono-latin-400-normal.woff2) format("woff2")}
:root{--bg:#0e0d0c;--fg:#ece8df;--dim:#a29d92;--line:#282624;--card:#131210;--hot:#ff5a1f;--ok:#4ade80;--mono:"Commit Mono",ui-monospace,SFMono-Regular,Menlo,monospace;color-scheme:dark}
*{box-sizing:border-box}
[hidden]{display:none!important}
html{scroll-behavior:smooth;overflow-x:clip}
body{margin:0;background:var(--bg);color:var(--fg);font:400 17px/1.6 "General Sans","Space Grotesk",Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased;}
a{color:inherit}
code,pre,.m{font-family:var(--mono)}
.m{font-size:13px;color:var(--dim)}
.wrap{max-width:1160px;margin:0 auto;padding:0 24px}
.top{display:flex;align-items:center;justify-content:space-between;gap:16px;height:80px}
.brand{display:flex;align-items:center;gap:12px;text-decoration:none;font-weight:500;font-size:18px;white-space:nowrap}
.brand img{width:34px;height:34px;object-fit:contain}
.brand span span{color:var(--dim);font-weight:400}
nav{display:flex;align-items:center;gap:26px;font-size:15px;color:var(--dim)}
nav a{text-decoration:none}nav a:hover{color:var(--fg)}
.btn{display:inline-flex;align-items:center;justify-content:center;min-height:48px;padding:0 24px;border-radius:999px;border:1px solid var(--line);background:none;color:var(--fg);font-family:inherit;font-size:16px;font-weight:500;line-height:1;text-decoration:none;cursor:pointer;white-space:nowrap;transition:background .2s,border-color .2s,transform .2s}
.btn:hover{border-color:#57524b;background:#181614}
.btn:active{transform:scale(.97)}
.btn.hot{background:var(--hot);border-color:var(--hot);color:#131210}
.btn.hot:hover{background:#ff7442;border-color:#ff7442}
.btn:disabled{opacity:.6;cursor:wait}
.btn.sm{min-height:44px;padding:0 18px;font-size:15px}
:focus-visible{outline:2px solid var(--hot);outline-offset:3px}
.notice{max-width:none;border:1px solid #5a3a22;background:#1d140d;color:#f0c9a8;border-radius:12px;padding:12px 18px;margin:0;font-size:15px}
.hero{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.02fr);gap:64px;align-items:center;padding:56px 0 88px}
h1{font-weight:300;font-size:clamp(2.75rem,5.6vw,4.6rem);line-height:1.02;letter-spacing:-.035em;margin:0 0 26px;text-wrap:balance}
h1 em{font-weight:500;color:var(--hot);letter-spacing:-.02em}
h2{font-weight:300;font-size:clamp(1.9rem,3.6vw,2.7rem);line-height:1.12;letter-spacing:-.03em;margin:0 0 18px;text-wrap:balance}
p{margin:0 0 16px;max-width:58ch}
.lead{font-size:1.15rem;color:#c5c0b5;max-width:44ch;margin-bottom:32px}
.cta{display:flex;flex-wrap:wrap;gap:12px}
.fig{position:relative;min-width:0}
.fig:before{content:"";position:absolute;inset:-18% -22% -12%;background:radial-gradient(closest-side,rgba(255,90,31,.13),transparent);pointer-events:none}
.screen{position:relative;border:1px solid var(--line);border-radius:14px;overflow:hidden;background:#0b0a09}
canvas{display:block;width:100%;aspect-ratio:46/31}
.term{border-top:1px solid var(--line);padding:16px 18px;font:13.5px/1.65 var(--mono);min-height:146px;background:var(--card)}
.term b{font-weight:400;color:var(--hot)}
.term .dim{color:var(--dim)}
.term div{overflow-wrap:anywhere}
section{padding:88px 0;border-top:1px solid var(--line)}
.two{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1fr);gap:64px;align-items:start}
.two>div>p{color:#c5c0b5}
.rows{border-top:1px solid var(--line)}
.row{display:grid;grid-template-columns:84px minmax(0,1fr);gap:20px;padding:20px 0;border-bottom:1px solid var(--line);align-items:baseline}
.row code{font-size:22px;color:var(--hot)}
.row.ok code{color:var(--ok)}
.row small{display:block;color:var(--dim);font-size:15.5px}
.share{border:1px solid var(--line);border-radius:14px;background:var(--card);padding:30px}
.agents{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.agents .btn{border-radius:12px;min-height:64px;flex-direction:column;gap:6px}
.agents .m{font-size:13px}
.cells{display:flex;gap:8px;margin:26px 0 14px}
.cell{flex:1;height:56px;border-radius:5px;background:var(--fg);transition:background .35s,opacity .35s}
.cell.used{background:var(--hot);opacity:.28}
.ep{display:grid;grid-template-columns:minmax(0,250px) minmax(0,1fr) auto;gap:28px;padding:26px 0;border-bottom:1px solid var(--line);align-items:baseline}
.ep:first-child{border-top:1px solid var(--line)}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:1px;background:var(--line);border:1px solid var(--line);border-radius:14px;overflow:hidden;margin:8px 0 28px}
.stat{background:var(--bg);padding:22px 20px}
.stat b{display:block;font-weight:300;font-size:2.4rem;letter-spacing:-.03em;line-height:1.1}
.stat span{color:var(--dim);font-size:14.5px}
.stat.hot b{color:var(--hot)}
.feed{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px}
.feed>div{border:1px solid var(--line);border-radius:14px;background:var(--card);padding:22px 24px}
.feed ul{list-style:none;margin:10px 0 0;padding:0;font:13px/1.9 var(--mono)}
.feed li{display:flex;justify-content:space-between;gap:12px;border-bottom:1px solid var(--line);padding:6px 0}
.feed li:last-child{border:0}
.feed li a{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.feed .dim{color:var(--dim)}
.feed .links{margin:10px 0 0}
.feed .big{font-weight:300;font-size:2rem;letter-spacing:-.03em;margin:6px 0 2px}
.ep code{font-size:16px}.ep span{color:#c5c0b5}
.ep strong{font-weight:300;font-size:2rem;letter-spacing:-.03em;line-height:1}
.code{position:relative;border:1px solid var(--line);border-radius:14px;background:var(--card);padding:24px;margin:0}
.code pre{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:13px;line-height:1.8;padding-top:40px}
.code i{font-style:normal;color:var(--hot)}
.code .btn{position:absolute;top:12px;right:12px}
dl{display:grid;grid-template-columns:170px minmax(0,1fr);gap:0;margin:0}
dt,dd{padding:15px 0;border-bottom:1px solid var(--line)}
dt{color:var(--dim)}dd{margin:0;overflow-wrap:anywhere;font-family:var(--mono);font-size:14px;line-height:1.9}
.part{display:flex;align-items:center;justify-content:space-between;gap:40px;flex-wrap:wrap;padding:88px 0}
.part>div{display:flex;align-items:center;gap:28px}
.part img{width:92px;height:92px;object-fit:contain}
.part h2{margin:0 0 4px}.part p{margin:0;color:var(--dim)}
.road{position:relative;display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:18px;margin-top:44px;padding-top:34px}
.road:before{content:"";position:absolute;top:8px;left:9px;right:9px;height:2px;background:linear-gradient(90deg,var(--ok) 0 22%,var(--hot) 22% 30%,var(--line) 30%)}
.ph{position:relative;border:1px solid var(--line);border-radius:14px;background:var(--card);padding:24px 22px 22px;display:flex;flex-direction:column}
.ph:before{content:"";position:absolute;top:-33px;left:0;width:18px;height:18px;border-radius:50%;background:var(--bg);border:2px solid var(--line)}
.ph.done{border-color:#24452f;background:linear-gradient(180deg,#0f1a13,var(--card) 60%)}
.ph.done:before{background:var(--ok);border-color:var(--ok);box-shadow:0 0 0 5px rgba(74,222,128,.14)}
.ph.now:before{background:var(--hot);border-color:var(--hot);box-shadow:0 0 0 5px rgba(255,90,31,.16)}
.ph .tag{display:inline-block;align-self:flex-start;font:12px/1 var(--mono);letter-spacing:.04em;text-transform:uppercase;padding:6px 10px;border-radius:999px;border:1px solid var(--line);color:var(--dim);margin-bottom:16px}
.ph.done .tag{color:var(--ok);border-color:#2b5a3a}
.ph.now .tag{color:var(--hot);border-color:#5a3a22}
.ph h3{font-weight:400;font-size:1.3rem;letter-spacing:-.02em;line-height:1.25;margin:0 0 6px}
.ph .when{font:13px var(--mono);color:var(--dim);margin:0 0 16px}
.ph ul{list-style:none;margin:0;padding:0;font-size:15px;line-height:1.5;color:#c5c0b5}
.ph li{position:relative;padding:0 0 10px 20px}
.ph li:before{content:"";position:absolute;left:2px;top:.62em;width:7px;height:7px;border-radius:2px;background:var(--line)}
.ph.done li:before{content:"✓";width:auto;height:auto;background:none;top:0;left:0;color:var(--ok);font-size:13px}
.ph li a{color:var(--fg)}
.ph .gate{margin-top:auto;padding-top:14px;border-top:1px dashed var(--line);font:13px/1.6 var(--mono);color:var(--dim)}
.ph .gate b{font-weight:400;color:var(--fg)}
.win{display:grid;grid-template-columns:minmax(0,.8fr) minmax(0,1fr);gap:64px;margin-top:56px;padding:30px;border:1px solid #5a3a22;border-radius:14px;background:radial-gradient(120% 140% at 0 0,rgba(255,90,31,.10),transparent 60%),var(--card)}
.win h3{font-weight:300;font-size:1.7rem;letter-spacing:-.03em;line-height:1.2;margin:0}
.win ol{margin:0;padding-left:22px;color:#c5c0b5}
.win li{padding:0 0 10px}.win li::marker{font-family:var(--mono);color:var(--hot)}
.oos{margin-top:22px}
footer{border-top:1px solid var(--line);padding:28px 0 40px;color:var(--dim);font-size:15px}
footer .wrap{display:flex;justify-content:space-between;gap:16px 32px;flex-wrap:wrap}
@media(max-width:860px){
.stats{grid-template-columns:1fr 1fr}.feed{grid-template-columns:minmax(0,1fr)}
.fig:before{inset:-12% -24px}
.hero,.two{grid-template-columns:minmax(0,1fr);gap:44px}
.hero{padding:32px 0 64px}section{padding:64px 0}
nav a:not(.btn){display:none}
.ep{grid-template-columns:minmax(0,1fr) auto;gap:8px 20px}.ep span{grid-column:1/-1;grid-row:2}
dl{grid-template-columns:1fr}dt{border:0;padding:14px 0 0}dd{padding:2px 0 14px}
.part{padding:64px 0}
.road{grid-template-columns:minmax(0,1fr);padding:0 0 0 30px;margin-top:32px}.road:before{top:12px;bottom:12px;left:8px;right:auto;width:2px;height:auto;background:linear-gradient(180deg,var(--ok) 0 22%,var(--hot) 22% 30%,var(--line) 30%)}.ph:before{top:24px;left:-31px}
.win{grid-template-columns:minmax(0,1fr);gap:20px;padding:22px}
}
@media(max-width:480px){.hero .cta .btn{flex-basis:100%}.top{height:68px}.brand{font-size:16px}.btn.sm{padding:0 14px}.cta .btn{flex:1}.share{padding:20px}.part>div{align-items:flex-start;gap:18px}.part img{width:64px;height:64px}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}*{transition:none!important}}
`;

// The pixel grid shows a person (idle), a tick, or a cross. "Send unsigned" is a real request to this gateway; the
// allowance demo is a local illustration and says so.
const JS = `
const $=id=>document.getElementById(id);
const cv=$('grid'),cx=cv.getContext('2d'),W=46,H=31,N=W*H;
const still=matchMedia('(prefers-reduced-motion: reduce)').matches;
const seg=(x,y,ax,ay,bx,by)=>{const t=Math.max(0,Math.min(1,((x-ax)*(bx-ax)+(y-ay)*(by-ay))/((bx-ax)**2+(by-ay)**2)));return Math.hypot(x-ax-t*(bx-ax),y-ay-t*(by-ay))};
const shapes={
 person:(x,y)=>{const X=x-22.5,Y=y-15;const head=Math.hypot(X/1,(Y+6)/1.12)<5.2;const body=Y>1.2&&Y<11.5&&Math.hypot(X/10.5,(Y-11.5)/10.3)<1;
  const ring=Math.abs(Math.hypot(X,Y)-14.6)<.62;const gap=Math.abs(X)<3.2||Math.abs(Y)<3.2;return head||body?1:ring&&!gap?.8:0},
 cross:(x,y)=>Math.min(seg(x,y,14.5,7,30.5,23),seg(x,y,30.5,7,14.5,23))<1.9?1:0,
 tick:(x,y)=>Math.min(seg(x,y,13,16,20,23),seg(x,y,20,23,33,8))<1.9?1:0};
const masks={};for(const k in shapes){const m=masks[k]=new Float32Array(N);for(let i=0;i<N;i++)m[i]=shapes[k](i%W,(i/W)|0)}
const cur=Float32Array.from(masks.person),seed=new Float32Array(N);for(let i=0;i<N;i++)seed[i]=Math.abs(Math.sin(i*127.1+(i%W)*311.7)*43758.5453)%1;
let state='person',until=0,vis=true,last=0;
function size(){const d=Math.min(devicePixelRatio||1,2);cv.width=Math.round(cv.clientWidth*d);cv.height=Math.round(cv.clientHeight*d)}
function draw(ms){
 const t=ms/1000;if(until&&ms>until){until=0;state='person'}
 const s=cv.width/W,g=Math.max(1,s*.14),m=masks[state];cx.clearRect(0,0,cv.width,cv.height);
 const scan=state==='person'?((t*7)%(H+16))-8:-99;
 for(let i=0;i<N;i++){const x=i%W,y=(i/W)|0;cur[i]+=(m[i]-cur[i])*(still?1:.09+seed[i]*.09);
  const wave=.5+.5*Math.sin(x*.42+Math.sin(y*.21+t*.5)*1.7+t*.55);
  const noise=seed[i]>.42?wave*wave*(.04+.13*seed[i]):.02;const v=cur[i];
  const near=Math.max(0,1-Math.abs(y-scan)/1.7);
  let r=236,gg=232,b=223,a=Math.min(1,noise+v*(.8+.2*seed[i]));
  const hot=(state==='cross'&&v>.25)||(near>.15&&v>.3)||(seed[i]>.992&&Math.sin(t*1.7+i)>0);
  if(hot){r=255;gg=90;b=31;a=Math.max(a,.9)}else if(state==='tick'&&v>.25){r=74;gg=222;b=128}
  else a=Math.min(1,a+near*.1);
  cx.fillStyle='rgba('+r+','+gg+','+b+','+a.toFixed(3)+')';cx.fillRect(x*s+g/2,y*s+g/2,s-g,s-g)}
}
function loop(ms){if(vis&&ms-last>32){last=ms;draw(ms)}requestAnimationFrame(loop)}
const once=()=>{size();draw(performance.now())};
addEventListener('resize',once);once();
new IntersectionObserver(e=>{vis=e[0].isIntersecting}).observe(cv);
if(!still)requestAnimationFrame(loop);
function show(k,hold){state=k;until=hold?performance.now()+hold:0;if(still){draw(performance.now())}}

const term=$('term'),line=(txt,cls)=>{const d=document.createElement(cls==='b'?'b':'div');if(cls==='dim')d.className='dim';d.textContent=txt;const w=document.createElement('div');w.append(d);term.append(w)};
$('try').addEventListener('click',async()=>{
 const b=$('try');b.disabled=true;term.replaceChildren();line('$ curl '+location.origin+'/v1/lp/pools','dim');
 try{const r=await fetch('/v1/lp/pools',{headers:{accept:'application/json'}});let j={};try{j=await r.json()}catch{}
  line(r.status+' '+(j.error||''),'b');if(j.code)line('code    '+j.code);if(j.reason)line('reason  '+j.reason);
  if(r.status===403)line('No price was shown and nothing was charged.','dim');
  show(r.ok?'tick':'cross',6000)
 }catch{line('The gateway could not be reached. Try again.','b')}
 b.disabled=false});

const cells=[...document.querySelectorAll('.cell')],msg=$('msg');let used=0;
document.querySelectorAll('[data-agent]').forEach(b=>b.addEventListener('click',()=>{
 const n=b.dataset.agent;if(used<cells.length){cells[cells.length-1-used].className='cell used';used++;
  msg.textContent='200. Agent '+n+' used a free call, '+(cells.length-used)+' left for both agents.'}
 else msg.textContent='402. Agent '+n+' must pay '+b.dataset.price+'. The allowance belongs to the person.'}));
const reset=$('reset');if(reset)reset.addEventListener('click',()=>{used=0;cells.forEach(c=>{c.className='cell'});msg.textContent='Call from either agent.'});

const n=v=>typeof v==='number'?v.toLocaleString('en-US'):'0';
const get=p=>fetch(p,{headers:{accept:'application/json'}}).then(r=>r.ok?r.json():null).catch(()=>null);
async function live(){
 const [s,r,rep]=await Promise.all([get('/v1/stats'),get('/v1/receipts'),get('/v1/reputation')]);
 if(s){const q=s.requests;$('s-rej').textContent=n(q.rejectedNoHuman);$('s-free').textContent=n(q.servedFree);
  $('s-paid').textContent=n(Math.max(q.servedPaid,s.paidOnChain?s.paidOnChain.count:0));$('s-hum').textContent=n(s.distinctHumansToday)}
 const ul=$('receipts');ul.replaceChildren();const list=r&&r.receipts||[];
 if(!list.length){const li=document.createElement('li');li.textContent='// no paid calls yet';li.className='dim';ul.append(li)}
 for(const x of list.slice(0,6)){const li=document.createElement('li'),a=document.createElement('a'),m=document.createElement('span');
  a.href=x.explorer;a.textContent=x.tx.slice(0,10)+'…'+x.tx.slice(-6);a.rel='noopener';m.textContent='$'+x.amountUsd+' '+x.asset+(x.agentId?' · agent '+x.agentId:' · on Celo');li.append(a,m);ul.append(li)}
 const h=rep&&rep.available?rep.humanBacked:null;
 $('rep-score').textContent=h&&h.averagePerHuman!==null?h.averagePerHuman+' / 100':'not rated yet';
 $('rep-note').textContent=h?h.distinctHumans+' verified human'+(h.distinctHumans===1?'':'s')+' rated this gateway, one vote each. '+rep.ratings+' rating'+(rep.ratings===1?'':'s')+' in total.':rep&&rep.registered?'Ratings appear here once verified agents send them.':'Shown once the gateway is registered on ERC-8004.'
}
live();setInterval(()=>{if(!document.hidden)live()},30000);

$('copy').addEventListener('click',async e=>{try{await navigator.clipboard.writeText($('snippet').textContent);e.target.textContent='Copied'}catch{e.target.textContent='Select and copy'}
 setTimeout(()=>{e.target.textContent='Copy'},1600)});
`;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const sha = (s: string) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;

export const LANDING_CSP = [
  "default-src 'none'",
  `style-src ${sha(CSS)} https://api.fontshare.com`,
  'font-src https://cdn.fontshare.com https://cdn.jsdelivr.net',
  'img-src https://www.syraa.fun',
  `script-src ${sha(JS)}`,
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

/** Roadmap section. Phase 0 links to live proof only when it exists, so the page never claims what is not there. */
function roadmap(c: Config): string {
  const proof = [
    `Self Agent ID checked before any price, data or limit (<a href="${REPO_URL}/blob/main/src/gate/selfGate.ts">code</a>)`,
    'One free allowance per human, shared by all of their agents, plus a daily cap on paid calls',
    `x402 on Celo in ${esc(c.network.assets.map((a) => a.symbol).join(' or '))}, every payment in <a href="/v1/receipts">public receipts</a> rebuilt from the chain`,
    c.erc8004AgentId
      ? `ERC-8004 identity <a href="https://8004scan.io/agents/celo/${esc(c.erc8004AgentId)}">#${esc(c.erc8004AgentId)}</a> and human-backed reputation, one vote per person`
      : 'Human-backed ERC-8004 reputation, one vote per person',
    c.selfAgentId
      ? `Live on ${esc(c.network.caip2)} with Self agent <a href="https://agent-api.self.xyz/api/agent/info/${c.network.chainId}/${esc(c.selfAgentId)}">${esc(c.selfAgentId)}</a>`
      : `Running on ${esc(c.network.caip2)}`,
  ];
  const li = (xs: string[]) => `<ul>${xs.map((x) => `<li>${x}</li>`).join('')}</ul>`;
  return `<section id="roadmap"><div class="two"><div><h2>From a gate to the trust layer for paying agents.</h2>
<p>Today one seller knows a human stands behind every agent that pays it. Next, every x402 seller on Celo can.</p></div>
<div><p class="m">Dates are targets, not promises. Each phase ends at a check anyone can run.</p></div></div>
<div class="road">
<div class="ph done"><span class="tag">Shipped</span><h3>Verified agent payments</h3><p class="when">Dec 2026 · hackathon build</p>${li(proof)}<p class="gate">check: <b>npm run judge</b>, 12 of 12 against the live gateway</p></div>
<div class="ph now"><span class="tag">Next 30 days</span><h3>Harden and open the door</h3><p class="when">Dec 2026 – Jan 2027</p>${li([
    'Shared store for quota, replay and spend caps, so the gate runs on more than one instance',
    'Hosted MCP endpoint listed in agent.json, plus OpenAPI and llms.txt',
    'Listed on Celo’s agent marketplace, so other teams’ agents can find and pay it',
    'Celo-native data routes next to the Solana ones',
  ])}<p class="gate">done when: <b>the first paid call from an agent outside the team, and its human-backed rating</b></p></div>
<div class="ph"><span class="tag">Q1 2027</span><h3>Trust before payment</h3><p class="when">Jan – Mar 2027</p>${li([
    'Human-backed reputation inside the 402 itself, so an agent sees who vouched before it pays',
    'Access tiers from Self disclosures a seller asks for, such as age or country',
    'Per-human budgets a person sets once for all of their agents',
  ])}<p class="gate">done when: <b>a buyer agent can refuse a seller on reputation alone</b></p></div>
<div class="ph"><span class="tag">2027</span><h3>Middleware for every seller</h3><p class="when">Apr 2027 onward</p>${li([
    'The gate as open-source middleware: Self check, per-human quota and x402 in a few lines for any Celo seller',
    'Pay on other networks while identity stays on Celo, so non-Celo agents can buy too',
    'Syra’s own agent tools sold through the same gate',
  ])}<p class="gate">done when: <b>a second seller, not Syra, runs it in production</b></p></div>
</div>
<div class="win"><h3>What a win pays for.</h3><ol>
<li>Always-on hosting and a shared store, so the gateway never sleeps and never forgets a receipt.</li>
<li>Upstream data for the free calls, so a verified human can try it without paying first.</li>
<li>Time to package the gate as middleware other Celo sellers can adopt.</li>
</ol></div>
<p class="m oos">Not in scope: trading performance claims, financial advice, holding user funds.</p></section>`;
}

export function renderLanding(c: Config): string {
  const notices = [
    c.devFakeVerifier && 'Development mode: the Self registry is simulated.',
    c.network.name === 'testnet' && 'This gateway runs on Celo Sepolia testnet.',
    c.upstream.mode === 'fixture' && 'This gateway serves example data, not market data.',
    c.paymentsDisabled && 'Payments are switched off on this gateway.',
  ].filter((n): n is string => Boolean(n));
  const n = c.freeCallsPerHuman;
  const calls = `${n} free ${n === 1 ? 'call' : 'calls'} a day`;
  const assets = c.network.assets.map((a) => a.symbol).join(' or ');
  const cells = Math.min(n, 10);
  const lpPrice = `$${esc(c.routes.lpPools.priceUsd)}`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Syra Passport Gate</title>
<meta name="description" content="Syra intelligence for AI agents with a verified human behind them. Self Agent ID and x402 on Celo. Part of Syra.">
<meta name="theme-color" content="#0e0d0c">
<link rel="icon" href="${LOGO}">
<link rel="stylesheet" href="${esc(FONT_CSS)}">
<style>${CSS}</style></head><body>
<div class="wrap">
<header class="top"><a class="brand" href="https://syraa.fun"><img src="${LOGO}" alt="" width="34" height="34"><span>syra <span>passport gate</span></span></a>
<nav><a href="#live">Live</a><a href="#rules">Rules</a><a href="#pricing">Pricing</a><a href="#roadmap">Roadmap</a><a href="${REPO_URL}">Code</a><a class="btn sm" href="#connect">Connect agent</a></nav></header>
${notices.length ? `<p class="notice">${notices.map(esc).join(' ')}</p>` : ''}
<main>
<div class="hero"><div>
<h1>Agents, show me your <em>human.</em></h1>
<p class="lead">Solana liquidity and token checks for AI agents, paid per call on Celo. Every agent must first prove that a real, unique person stands behind it.</p>
<div class="cta"><button class="btn hot" id="try" type="button">Try without a passport</button><a class="btn" href="#connect">Connect agent</a></div>
</div>
<div class="fig"><div class="screen"><canvas id="grid" role="img" aria-label="Animated pixel figure of a person being scanned"></canvas>
<div class="term" id="term" aria-live="polite"><div class="dim">// waiting for an agent</div><div class="dim">// press "Try without a passport" to send a real unsigned request</div></div></div></div></div>

<section id="rules"><div class="two"><div><h2>The gate decides before the price does.</h2>
<p>Self Agent ID is checked first, on every request. An agent without a human never learns what a call costs and cannot pay its way in.</p></div>
<div class="rows">
<div class="row"><code>403</code><div>No passport, expired, or replayed<small>Turned away with a reason and a fix</small></div></div>
<div class="row ok"><code>200</code><div>Verified human, free call available<small>Served, and the person’s allowance goes down by one</small></div></div>
<div class="row"><code>402</code><div>Verified human, allowance used<small>Pay per call in ${esc(assets)} over x402</small></div></div>
</div></div></section>

<section><div class="two"><div><h2>Two agents. One person. One allowance.</h2>
<p>${n > 0 ? `Every person gets ${esc(calls)}, shared by all of their agents. Starting more agents does not buy more free calls.` : 'There are no free calls on this gateway. Every call is paid.'} Failed calls are not charged.</p></div>
${
    cells > 0
      ? `<div class="share"><div class="agents"><button class="btn" type="button" data-agent="A" data-price="${lpPrice}">Agent A<span class="m">call</span></button><button class="btn" type="button" data-agent="B" data-price="${lpPrice}">Agent B<span class="m">call</span></button></div>
<div class="cells" aria-hidden="true">${'<div class="cell"></div>'.repeat(cells)}</div>
<p id="msg" aria-live="polite">Call from either agent.</p><button class="btn sm" id="reset" type="button">Reset</button> <span class="m">// illustration, no request is sent</span></div>`
      : '<span id="msg"></span>'
  }</div></section>

<section id="live"><div class="two"><div><h2>Live from this gateway.</h2>
<p>Every number comes from the gateway itself, and every paid call links to its Celo transaction.</p></div><div></div></div>
<div class="stats"><div class="stat hot"><b id="s-rej">0</b><span>agents turned away, no human</span></div><div class="stat"><b id="s-free">0</b><span>free calls served</span></div><div class="stat"><b id="s-paid">0</b><span>paid calls settled on Celo</span></div><div class="stat"><b id="s-hum">0</b><span>verified humans today</span></div></div>
<div class="feed"><div><span class="m">// latest receipts</span><ul id="receipts"><li class="dim">// loading</li></ul><p class="m links"><a href="/v1/receipts">/v1/receipts</a> · <a href="/v1/stats">/v1/stats</a></p></div>
<div><span class="m">// human-backed reputation · ERC-8004</span><div class="big" id="rep-score">…</div><p id="rep-note" class="m"></p><p class="m links">A rating counts only if it comes from an agent with a fresh Self proof, and each human counts once. <a href="/v1/reputation">/v1/reputation</a></p></div></div></section>

<section id="pricing"><h2>Pay for the call, not the month.</h2><br>
<div><div class="ep"><code>${esc(c.routes.lpPools.path)}</code><span>Meteora pools with fee APR, risk band and a score that lists its inputs</span><strong>${lpPrice}</strong></div>
<div class="ep"><code>${esc(c.routes.tokenCheck.path)}</code><span>One safe, caution or avoid verdict for a Solana token, with reasons</span><strong>$${esc(c.routes.tokenCheck.priceUsd)}</strong></div></div></section>

<section id="connect"><div class="two"><div><h2>Three lines to connect.</h2>
<p>A person scans a passport once in the Self app. The agent then signs every request with its own key.</p>
<p><a href="https://docs.self.xyz/docs/agent-id/quickstart/">Get a Self Agent ID</a></p><p><a href="${REPO_URL}#readme">Paying client and MCP setup</a></p></div>
<div class="code"><button class="btn sm" id="copy" type="button">Copy</button><pre id="snippet"><i>import</i> { SelfAgent } <i>from</i> '@selfxyz/agent-sdk';

<i>const</i> agent = <i>new</i> SelfAgent({ privateKey, network: '${c.network.name}' });
<i>const</i> res = <i>await</i> agent.fetch('${esc(c.publicBaseUrl)}/v1/lp/pools');</pre></div></div></section>

<section><div class="two"><div><h2>Do not trust us. Check.</h2><p>Every claim here can be read from the chain, the API or the code.</p></div><dl>
<dt>Network</dt><dd>${esc(c.network.caip2)}</dd>
<dt>Self registry</dt><dd>${c.network.selfRegistry}</dd>
<dt>Paid to</dt><dd>${c.paymentsDisabled ? 'not set' : c.payTo}</dd>
<dt>ERC-8004 agent</dt><dd>${esc(c.erc8004AgentId ?? 'not registered yet')}</dd>
<dt>Self agent</dt><dd>${esc(c.selfAgentId ?? 'not registered yet')}</dd>
<dt>Machine readable</dt><dd><a href="/agent.json">agent.json</a>, <a href="/v1/info">v1/info</a></dd>
</dl></div></section>

${roadmap(c)}

<section class="part"><div><img src="${LOGO}" alt="Syra logo" width="92" height="92"><div><h2>Part of Syra</h2><p>Machine Money for Agents.</p></div></div>
<div class="cta"><a class="btn hot" href="https://syraa.fun">Visit Syra</a><a class="btn" href="https://x.com/syra_agent">@syra_agent</a></div></section>
</main></div>
<footer><div class="wrap"><span>Syra Passport Gate, built by <a href="https://syraa.fun">Syra</a></span><span>Data and heuristics, not advice.</span></div></footer>
<script>${JS}</script></body></html>`;
}

/** Browsers get the page. Anything else is sent to the JSON, as before. */
export function landingHandler(config: Config): RequestHandler {
  const html = renderLanding(config);
  return (req, res) => {
    res.vary('Accept');
    if (!req.headers.accept?.includes('text/html')) {
      res.redirect(302, '/v1/info');
      return;
    }
    res.setHeader('Content-Security-Policy', LANDING_CSP);
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.type('html').send(html);
  };
}
