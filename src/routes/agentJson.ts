import type { RequestHandler } from 'express';
import type { Config } from '../config.js';

/** ERC-8004 registration file. https://docs.celo.org/build-on-celo/build-with-ai/8004 */
export function buildAgentJson(config: Config) {
  const registrations = [];
  if (config.erc8004AgentId)
    registrations.push({
      agentId: Number(config.erc8004AgentId),
      agentRegistry: `${config.network.caip2}:${config.network.erc8004Identity}`,
    });
  if (config.selfAgentId)
    registrations.push({
      agentId: Number(config.selfAgentId),
      agentRegistry: `${config.network.caip2}:${config.network.selfRegistry}`,
    });
  return {
    type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
    name: 'Syra Passport Gate',
    description:
      'Pay-per-call Syra intelligence on Celo, served only to agents backed by a real, unique human (Self Agent ID). Free quota per human, x402 after that. Data and heuristics, not advice.',
    image: 'https://www.syraa.fun/images/logo.jpg',
    services: [
      { name: 'web', endpoint: `${config.publicBaseUrl}/v1/info` },
      // Our MCP server is stdio, so there is no hosted endpoint to advertise unless one is configured.
      ...(config.mcpServiceUrl ? [{ name: 'MCP', endpoint: config.mcpServiceUrl }] : []),
    ],
    x402Support: true,
    active: true,
    supportedTrust: ['reputation'],
    registrations,
  };
}

export function agentJsonHandler(config: Config): RequestHandler {
  const body = buildAgentJson(config);
  return (_req, res) => {
    res.json(body);
  };
}
