import { createHash } from 'node:crypto';
import type { RequestHandler } from 'express';
import type { Config } from '../config.js';

export const REPO_URL = 'https://github.com/ikhwanhsn/syra-passport-gate';

const CSS = `
:root{--paper:#e9efee;--card:#f6f9f8;--ink:#12263f;--soft:#4b5d70;--line:#b9c8c8;--stamp:#b3261e;--pass:#0b6b4f}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0;background:var(--paper);color:var(--ink);font:17px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:1040px;margin:0 auto;padding:28px 20px 0}
a{color:inherit;text-underline-offset:3px}
code,pre,.mrz,.k{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
header{display:flex;justify-content:space-between;gap:16px;font-weight:600}
nav{display:flex;gap:18px;font-weight:400}
.hero{display:grid;grid-template-columns:1.15fr 1fr;gap:48px;align-items:center;padding:64px 0 56px}
h1{font-size:clamp(2.1rem,5vw,3.5rem);line-height:1.06;letter-spacing:-.025em;margin:0 0 20px;text-wrap:balance}
h2{font-size:1.45rem;letter-spacing:-.01em;margin:0 0 16px}
p{margin:0 0 14px;max-width:62ch}
.lead{font-size:1.15rem;color:var(--soft)}
.card{background:var(--card);border:1px solid var(--line);border-radius:10px;overflow:hidden;min-width:0}
.card-top{display:flex;justify-content:space-between;align-items:center;gap:12px;padding:14px 18px;border-bottom:1px solid var(--line)}
.snippet{padding:18px}
.out{min-height:270px;padding:18px;position:relative}
pre{margin:0;white-space:pre-wrap;overflow-wrap:anywhere;font-size:14px;line-height:1.5}
button{font:inherit;font-weight:600;color:#fff;background:var(--ink);border:0;border-radius:7px;padding:9px 16px;min-height:44px;white-space:nowrap;cursor:pointer}
button:hover{background:#1d3a5f}
button:disabled{opacity:.6;cursor:wait}
:focus-visible{outline:3px solid #2f7fb8;outline-offset:2px}
.stamp{display:inline-block;margin-bottom:14px;border:3px solid var(--stamp);color:var(--stamp);border-radius:6px;padding:3px 12px;font-weight:800;letter-spacing:.03em;transform:rotate(-3deg)}
.stamp.ok{border-color:var(--pass);color:var(--pass)}
section{padding:44px 0;border-top:1px solid var(--line)}
table{width:100%;border-collapse:collapse}
td,th{text-align:left;padding:11px 14px 11px 0;border-bottom:1px solid var(--line);vertical-align:top}
th{font-weight:600}
td code{white-space:nowrap;font-size:15px}
.right{text-align:right;padding-right:0;white-space:nowrap}
dl{display:grid;grid-template-columns:max-content 1fr;gap:9px 24px;margin:0}
dt{color:var(--soft)}dd{margin:0;overflow-wrap:anywhere}
.notice{background:#fff4d6;border:1px solid #d9b650;border-radius:8px;padding:11px 16px;margin:20px 0 0;max-width:none}
footer{padding:28px 0 20px;color:var(--soft);border-top:1px solid var(--line)}
.mrz{background:var(--card);border-top:1px solid var(--line);padding:16px 20px;font-size:clamp(11px,2vw,18px);letter-spacing:.12em;overflow:hidden;white-space:nowrap;color:var(--soft)}
@media(max-width:760px){.hero{grid-template-columns:minmax(0,1fr);gap:32px;padding:40px 0}dl{grid-template-columns:1fr;gap:2px}dd{margin-bottom:10px}td,th{padding-right:10px}thead{display:none}td{display:block;border:0;padding:2px 0}tr{display:block;padding:12px 0;border-bottom:1px solid var(--line)}.right{text-align:left}.card-top{font-size:15px}}
`;

// Sends a real unsigned request to this gateway and shows its real answer.
const JS = `
const b=document.getElementById('try'),o=document.getElementById('out'),s=document.getElementById('stamp');
b.addEventListener('click',async()=>{
  b.disabled=true;s.hidden=true;o.textContent='Sending...';
  try{
    const r=await fetch('/v1/lp/pools',{headers:{accept:'application/json'}});
    const t=await r.text();let j;try{j=JSON.parse(t)}catch{j=t}
    s.className=r.ok?'stamp ok':'stamp';
    s.textContent=r.status===403?'Turned away, 403':'HTTP '+r.status;s.hidden=false;
    o.textContent=typeof j==='string'?j:JSON.stringify(j,null,2);
  }catch{o.textContent='The gateway could not be reached. Try again.'}
  b.disabled=false;
});
`;

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const sha = (s: string) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`;

export const LANDING_CSP = [
  "default-src 'none'",
  `style-src ${sha(CSS)}`,
  `script-src ${sha(JS)}`,
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ');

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
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Syra Passport Gate</title>
<meta name="description" content="Syra intelligence for AI agents with a verified human behind them. Self Agent ID and x402 on Celo.">
<style>${CSS}</style></head><body><main>
<header><span>Syra Passport Gate</span><nav><a href="/v1/info">API info</a><a href="${REPO_URL}">Code</a></nav></header>
${notices.length ? `<p class="notice">${notices.map(esc).join(' ')}</p>` : ''}
<div class="hero"><div>
<h1>Data for agents with a human behind them.</h1>
<p class="lead">Syra Passport Gate sells pay-per-call Solana liquidity and token checks to AI agents. Each agent must first prove, with Self Agent ID, that a real and unique person stands behind it.</p>
<p>No proof, no data. The agent does not even see a price.</p>
</div>
<div class="card"><div class="card-top"><code>GET /v1/lp/pools</code><button id="try" type="button">Send unsigned</button></div>
<div class="out" aria-live="polite"><div id="stamp" class="stamp" hidden></div><pre id="out">Press the button to call this gateway with no passport and see its answer.</pre></div></div></div>
<section><h2>One person, one allowance</h2>
<p>${n > 0 ? `Every person gets ${esc(calls)}. All of their agents share that allowance, so starting more agents does not buy more free calls.` : 'There are no free calls. Every call is paid.'} After that, an agent pays per call in ${esc(assets)} over x402 on Celo. Failed calls are not charged.</p>
<table><thead><tr><th>Endpoint</th><th>Returns</th><th class="right">Price per call</th></tr></thead><tbody>
<tr><td><code>${esc(c.routes.lpPools.path)}</code></td><td>Meteora pools with fee APR, risk band and a score that lists its inputs</td><td class="right">$${esc(c.routes.lpPools.priceUsd)}</td></tr>
<tr><td><code>${esc(c.routes.tokenCheck.path)}</code></td><td>One safe, caution or avoid verdict for a Solana token, with reasons</td><td class="right">$${esc(c.routes.tokenCheck.priceUsd)}</td></tr>
</tbody></table></section>
<section><h2>Connect an agent</h2>
<p>A person registers the agent once by scanning a passport in the Self app. The agent then signs every request.</p>
<div class="card snippet"><pre>import { SelfAgent } from '@selfxyz/agent-sdk';

const agent = new SelfAgent({ privateKey, network: '${c.network.name}' });
const res = await agent.fetch('${esc(c.publicBaseUrl)}/v1/lp/pools');</pre></div>
<p><br><a href="https://docs.self.xyz/docs/agent-id/quickstart/">Get a Self Agent ID</a>. Paying clients and the MCP server for Claude and Cursor are in the <a href="${REPO_URL}#readme">README</a>.</p></section>
<section><h2>Check it yourself</h2><dl>
<dt>Network</dt><dd class="k">${esc(c.network.caip2)}</dd>
<dt>Self registry</dt><dd class="k">${c.network.selfRegistry}</dd>
<dt>Paid to</dt><dd class="k">${c.paymentsDisabled ? 'not set' : c.payTo}</dd>
<dt>ERC-8004 agent</dt><dd class="k">${esc(c.erc8004AgentId ?? 'not registered yet')}</dd>
<dt>Self agent</dt><dd class="k">${esc(c.selfAgentId ?? 'not registered yet')}</dd>
<dt>Registration file</dt><dd><a href="/agent.json">agent.json</a></dd>
</dl></section>
<footer>Machine Money for Agents, by <a href="https://syraa.fun">Syra</a>. Data and heuristics, not advice.</footer>
</main><div class="mrz" aria-hidden="true">AG&lt;SYRA&lt;&lt;PASSPORT&lt;GATE&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</div>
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
