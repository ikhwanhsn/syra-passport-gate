import { pino } from 'pino';
import { createPublicClient, http } from 'viem';
import { buildApp } from './app.js';
import { loadConfig, type Config } from './config.js';
import { createFakeRegistryVerifier, parseDevAgents } from './gate/devVerifier.js';
import { FileQuotaStore, MemoryQuotaStore } from './gate/quota.js';
import { createHumanResolver, createSelfVerifier } from './gate/verifier.js';
import { assertAssetsOnchain } from './networks.js';
import { createFacilitator } from './pay/x402.js';
import { withCache } from './upstream/cache.js';
import { createFixtureAdapter } from './upstream/fixture.js';
import { createLiveFromConfig } from './upstream/live.js';

const logger = pino({ name: 'passport-gate' });

async function main(config: Config): Promise<void> {
  if (!config.devFakeVerifier)
    await assertAssetsOnchain(config.network, createPublicClient({ transport: http(config.network.rpcUrl) }));

  const identity = config.devFakeVerifier
    ? createFakeRegistryVerifier(parseDevAgents(config.devVerifiedAgents))
    : { verifier: createSelfVerifier(config), resolveHuman: createHumanResolver(config) };
  if (config.devFakeVerifier) logger.warn('DEV_FAKE_VERIFIER is on: the Self registry is simulated');

  const upstream =
    config.upstream.mode === 'live'
      ? createLiveFromConfig(config, (r) => logger.info(r, 'upstream paid'))
      : createFixtureAdapter();

  const app = buildApp({
    config,
    ...identity,
    facilitator: createFacilitator(config),
    upstream: withCache(upstream),
    quotaStore: config.quotaStore === 'file' ? new FileQuotaStore(config.quotaFile) : new MemoryQuotaStore(),
    logger,
  });
  const server = app.listen(config.port, (err) => {
    if (err) {
      logger.fatal({ message: err.message }, 'cannot listen');
      process.exit(1);
    }
    logger.info(
      { port: config.port, network: config.network.name, upstream: config.upstream.mode, paymentsEnabled: !config.paymentsDisabled },
      'Syra Passport Gate listening',
    );
  });
  server.requestTimeout = 60_000;
  // Render sends SIGTERM on deploy. Let paid calls in flight finish and settle first.
  const stop = (signal: string) => {
    logger.info({ signal }, 'shutting down');
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 25_000).unref();
  };
  process.once('SIGTERM', () => stop('SIGTERM'));
  process.once('SIGINT', () => stop('SIGINT'));
}

process.on('unhandledRejection', (err) => {
  logger.error({ errorName: err instanceof Error ? err.name : 'unknown' }, 'unhandled rejection');
});

try {
  await main(loadConfig());
} catch (err) {
  logger.fatal({ message: err instanceof Error ? err.message : 'unknown' }, 'startup failed');
  process.exit(1);
}
