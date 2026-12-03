import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { baseUnitsToUsd, usdToBaseUnits } from '../src/money.js';
import { assertAssetsOnchain, assertPaymentAsset, LOOKALIKE_ASSETS, NETWORKS } from '../src/networks.js';
import { PAY_TO } from './helpers.js';

const KEY = '0x' + '1'.repeat(64);
const main = {
  NETWORK: 'mainnet', SELLER_PAY_TO: PAY_TO, X402_API_KEY: 'k', QUOTA_SALT: 'a-long-enough-salt',
  UPSTREAM_MODE: 'live', UPSTREAM_PAYER_PRIVATE_KEY: KEY, ALLOW_UPSTREAM_SPEND: '1',
};

describe('config', () => {
  it('accepts a complete mainnet config and defaults to mainnet', () => {
    const c = loadConfig({ ...main, NETWORK: '' });
    expect(c.network.caip2).toBe('eip155:42220');
    expect(c.routes.lpPools.priceBaseUnits).toBe(50_000n);
    expect(c.routes.tokenCheck.priceBaseUnits).toBe(30_000n);
  });

  it.each(['X402_API_KEY', 'SELLER_PAY_TO', 'QUOTA_SALT', 'UPSTREAM_PAYER_PRIVATE_KEY', 'ALLOW_UPSTREAM_SPEND'])(
    'refuses mainnet without %s', (name) => {
      expect(() => loadConfig({ ...main, [name]: '' })).toThrow(new RegExp(name));
    },
  );

  it.each([
    [{ DEV_FAKE_VERIFIER: '1' }, /DEV_FAKE_VERIFIER/],
    [{ SELF_NETWORK: 'testnet' }, /SELF_NETWORK/],
    [{ X402_NETWORK: 'testnet' }, /X402_NETWORK/],
    [{ UPSTREAM_MODE: 'fixture' }, /fixture/],
    [{ PRICE_LP_POOLS_USD: '0.033' }, /does not cover/],
    [{ PRICE_LP_POOLS_USD: '$0.05' }, /PRICE_LP_POOLS_USD/],
    [{ SELLER_PAY_TO: '0x123' }, /SELLER_PAY_TO/],
    [{ QUOTA_SALT: 'short' }, /QUOTA_SALT/],
  ])('refuses %j on mainnet', (over, re) => {
    expect(() => loadConfig({ ...main, ...over })).toThrow(re);
  });

  it('refuses the fake verifier in production and never echoes a bad key', () => {
    expect(() => loadConfig({ NETWORK: 'testnet', DEV_FAKE_VERIFIER: '1', NODE_ENV: 'production' })).toThrow(/DEV_FAKE_VERIFIER/);
    const bad = '0xdeadbeefsecret';
    try {
      loadConfig({ ...main, UPSTREAM_PAYER_PRIVATE_KEY: bad });
      expect.unreachable();
    } catch (e) {
      expect(String(e)).not.toContain(bad);
    }
  });
});

describe('payment assets', () => {
  it('rejects 18-decimal lookalikes by address and by decimals', () => {
    for (const a of LOOKALIKE_ASSETS) expect(() => assertPaymentAsset(a, 6)).toThrow(/adapter/);
    for (const a of NETWORKS.mainnet.assets) {
      expect(() => assertPaymentAsset(a.address, 18)).toThrow(/decimals/);
      expect(() => assertPaymentAsset(a.address, 6)).not.toThrow();
    }
  });

  it('refuses to start when the chain reports the wrong decimals', async () => {
    await expect(assertAssetsOnchain(NETWORKS.mainnet, { readContract: async () => 18 })).rejects.toThrow(/18 decimals/);
    await expect(assertAssetsOnchain(NETWORKS.mainnet, { readContract: async () => 6 })).resolves.toBeUndefined();
  });

  it('converts money exactly', () => {
    expect(usdToBaseUnits('0.01')).toBe(10_000n);
    expect(usdToBaseUnits('1.1')).toBe(1_100_000n);
    expect(usdToBaseUnits('0.0000001')).toBe(1n);
    expect(baseUnitsToUsd(50_000n)).toBe('0.05');
    for (const bad of ['', '-1', '1e3', '.5', 'abc']) expect(() => usdToBaseUnits(bad)).toThrow();
  });
});
