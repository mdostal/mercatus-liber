/**
 * Agent access is on by default. A store turns all of it off with `agentAccess: false`
 * (or the `AGENT_ACCESS=off` environment variable), or turns off one part.
 */
export interface AgentAccessOptions {
  /** llms.txt and the MCP server card. Default true. */
  discovery?: boolean;
  /** The public shopper MCP endpoint. Default true. */
  mcp?: boolean;
  /** UCP checkout sessions (REST) and the /.well-known/ucp profile. Default true. */
  ucp?: boolean;
  /** ACP checkout sessions. Default true, but they also need API keys issued to agent platforms. */
  acp?: boolean;
  /** Most units of one item an agent may put in a cart line. Default 10. */
  maxQuantityPerLine?: number;
  /** Most lines an agent may put in one cart. Default 20. */
  maxLinesPerCart?: number;
}

export type AgentAccessConfig = false | AgentAccessOptions | undefined;

export interface ResolvedAgentAccess {
  discovery: boolean;
  mcp: boolean;
  ucp: boolean;
  acp: boolean;
  maxQuantityPerLine: number;
  maxLinesPerCart: number;
}

const OFF_VALUES = new Set(["off", "false", "0", "no", "disabled"]);

/** Resolves a store's setting and the AGENT_ACCESS environment variable (which wins when it says off). */
export function resolveAgentAccess(config: AgentAccessConfig, env: Record<string, string | undefined> = {}): ResolvedAgentAccess {
  const envValue = env.AGENT_ACCESS?.trim().toLowerCase();
  const off = config === false || (envValue !== undefined && OFF_VALUES.has(envValue));
  const options = config === false || config === undefined ? {} : config;
  return {
    discovery: !off && options.discovery !== false,
    mcp: !off && options.mcp !== false,
    ucp: !off && options.ucp !== false,
    acp: !off && options.acp !== false,
    maxQuantityPerLine: positiveInt(options.maxQuantityPerLine, 10),
    maxLinesPerCart: positiveInt(options.maxLinesPerCart, 20),
  };
}

function positiveInt(value: number | undefined, fallback: number): number {
  return value !== undefined && Number.isInteger(value) && value > 0 ? value : fallback;
}
