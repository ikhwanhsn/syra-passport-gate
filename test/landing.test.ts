import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { renderLanding } from '../src/routes/landing.js';
import { start } from './helpers.js';

it('serves browsers a page whose inline code matches its CSP', async () => {
  const h = await start([]);
  const r = await fetch(h.url, { headers: { accept: 'text/html' } });
  const html = await r.text();
  const csp = r.headers.get('content-security-policy')!;
  expect(r.headers.get('content-type')).toContain('text/html');
  for (const tag of ['style', 'script']) {
    const inline = new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(html)![1]!;
    expect(csp).toContain(createHash('sha256').update(inline).digest('base64'));
  }
  expect(html).toContain('$0.05');
  expect(html).toContain('example data');
  expect(html).not.toContain('test-salt');
});

it('still sends agents to the JSON', async () => {
  const h = await start([]);
  const r = await fetch(h.url, { redirect: 'manual' });
  expect([r.status, r.headers.get('location')]).toEqual([302, '/v1/info']);
});

it('shows live mainnet settings without warnings and escapes config', () => {
  const html = renderLanding(loadConfig({
    NETWORK: 'mainnet', SELLER_PAY_TO: '0x1111111111111111111111111111111111111111', X402_API_KEY: 'sekret-key',
    QUOTA_SALT: 'a-long-enough-salt', UPSTREAM_MODE: 'live', UPSTREAM_PAYER_PRIVATE_KEY: '0x' + '1'.repeat(64),
    ALLOW_UPSTREAM_SPEND: '1', FREE_CALLS_PER_HUMAN: '1', PUBLIC_BASE_URL: "https://x.test/?a='<b>",
  }));
  expect(html).not.toContain('class="notice"');
  expect(html).toContain('1 free call a day');
  expect(html).not.toContain("'<b>");
  expect(html).not.toContain('sekret-key');
  expect(html).not.toContain('1'.repeat(64));
});
