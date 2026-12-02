#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import {
  VOLUNTAS_DEFAULT_ORIGIN,
  buildRfqTicketLink,
  calculateEscrowFeeBreakdown,
} from "./math.mjs";

const PROTOCOL_VERSION = "2024-11-05";
const SERVER_INFO = {
  name: "voluntas-mcp",
  version: "1.0.0",
};

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
};

const LOCAL_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

export const MCP_TOOLS = [
  {
    name: "voluntas_get_spot_prices",
    description:
      "Fetch live Elysium Mainnet (Chain ID 99901) USD spot prices, 24h DEX volumes, and AMM pool liquidity across HYPE, WHYPE, USDC, KNTQ, MONTRA, VOLTA, PERP, BLOB, AGORA, and optional custom ERC-20 addresses.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        tokens: {
          type: "array",
          description: "Optional list of up to 4 custom 0x ERC-20 addresses on Elysium Mainnet.",
          items: { type: "string", pattern: "^0x[a-fA-F0-9]{40}$" },
          maxItems: 4,
        },
      },
    },
  },
  {
    name: "voluntas_simulate_otc_quote",
    description:
      "Simulate zero-slippage Voluntas OTC execution vs constant-product Elysium AMM pool impact, returning exact BigInt protocol fee, seller net floor, AMM price impact %, USD savings, and a shareable /rfq deal URL.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        side: { type: "string", enum: ["SELL", "BUY"], default: "SELL" },
        baseSymbol: {
          type: "string",
          description: "Base token symbol (e.g. HYPE, MONTRA, KNTQ, VOLTA, PERP, BLOB, AGORA).",
          default: "HYPE",
        },
        quoteSymbol: {
          type: "string",
          description: "Quote settlement token symbol (e.g. USDC, HYPE, KNTQ).",
          default: "USDC",
        },
        quantity: {
          type: "string",
          description: "Human-readable base token quantity (e.g. '100' or '250000').",
          default: "100",
        },
        holderTier: {
          type: "boolean",
          description: "Apply the 10 bps $VLNT holder tier instead of 20 bps standard fee.",
          default: false,
        },
      },
    },
  },
  {
    name: "voluntas_get_wallet_standing",
    description:
      "Inspect live on-chain Elysium Mainnet (99901) block height, Native HYPE, Bridged USDC, and $VLNT balances for an EVM wallet, plus Voluntas settlement fee tier (20 bps vs 10 bps), agent slot quota (3 vs 10), and governance eligibility.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["wallet"],
      properties: {
        wallet: {
          type: "string",
          description: "EVM wallet address (0x followed by 40 hex characters).",
          pattern: "^0x[a-fA-F0-9]{40}$",
        },
      },
    },
  },
  {
    name: "voluntas_list_otc_mandates",
    description:
      "List active sanitized public OTC agent mandates, ongoing bilateral negotiations, and protocol telemetry on Elysium Mainnet (private reservation limits are never exposed).",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        side: {
          type: "string",
          enum: ["SELL", "BUY"],
          description: "Optional filter by mandate side.",
        },
        baseSymbol: {
          type: "string",
          description: "Optional filter by base token symbol (e.g. HYPE, MONTRA).",
        },
      },
    },
  },
  {
    name: "voluntas_get_governance_state",
    description:
      "Query active $VLNT governance proposals (VIP-01, VIP-02, VIP-03), live quorum progress, and cryptographically signed EIP-191 ballot receipts on Elysium Mainnet.",
    annotations: READ_ONLY_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        voter: {
          type: "string",
          description: "Optional 0x wallet address to inspect recorded choices.",
          pattern: "^0x[a-fA-F0-9]{40}$",
        },
      },
    },
  },
  {
    name: "voluntas_calculate_escrow_fee",
    description:
      "Pure local BigInt escrow calculator matching VoluntasEscrow.sol floor math (20 bps standard, 10 bps $VLNT holder, 50 bps max ceiling). Supports computing net from gross or minimal gross required for a target seller net floor.",
    annotations: LOCAL_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["amountHuman"],
      properties: {
        amountHuman: {
          type: "string",
          description: "Decimal token amount (e.g. '10000' or '250.75').",
        },
        decimals: {
          type: "integer",
          minimum: 0,
          maximum: 36,
          default: 6,
        },
        feeBps: {
          type: "integer",
          minimum: 0,
          maximum: 50,
          default: 20,
        },
        mode: {
          type: "string",
          enum: ["from_gross", "for_seller_net"],
          default: "from_gross",
        },
      },
    },
  },
  {
    name: "voluntas_build_rfq_link",
    description:
      "Generate a canonical shareable Voluntas OTC deal ticket URL (https://voluntas.trade/rfq?...) for zero-slippage counterparty execution on Elysium Mainnet.",
    annotations: LOCAL_ANNOTATIONS,
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["side", "baseSymbol", "quoteSymbol", "quantity"],
      properties: {
        side: { type: "string", enum: ["SELL", "BUY"] },
        baseSymbol: { type: "string" },
        quoteSymbol: { type: "string" },
        quantity: { type: "string" },
        makerWallet: { type: "string", pattern: "^0x[a-fA-F0-9]{40}$" },
        isPrivate: { type: "boolean", default: false },
      },
    },
  },
];

async function fetchVoluntasJson(pathname, { baseUrl, fetchImpl }) {
  const origin = (baseUrl || process.env.VOLUNTAS_API_URL || VOLUNTAS_DEFAULT_ORIGIN).replace(
    /\/+$/,
    ""
  );
  const fn = fetchImpl || globalThis.fetch;
  const res = await fn(`${origin}${pathname}`, {
    headers: {
      Accept: "application/json",
      "User-Agent": "voluntas-mcp/1.0.0",
    },
    signal: AbortSignal.timeout(10_000),
  });
  const text = await res.text();
  const parsed = text ? JSON.parse(text) : {};
  if (!res.ok) {
    throw new Error(parsed?.error || `HTTP ${res.status} on ${pathname}`);
  }
  return parsed;
}

export async function executeVoluntasTool(name, args = {}, options = {}) {
  switch (name) {
    case "voluntas_get_spot_prices": {
      const tokens = Array.isArray(args.tokens)
        ? args.tokens
            .map((t) => String(t).trim().toLowerCase())
            .filter((t) => /^0x[a-f0-9]{40}$/.test(t))
            .slice(0, 4)
        : [];
      const qs = tokens.length > 0 ? `?tokens=${encodeURIComponent(tokens.join(","))}` : "";
      return fetchVoluntasJson(`/api/spot${qs}`, options);
    }

    case "voluntas_simulate_otc_quote": {
      const qs = new URLSearchParams();
      if (args.side) qs.set("side", String(args.side));
      if (args.baseSymbol) qs.set("base", String(args.baseSymbol));
      if (args.quoteSymbol) qs.set("quote", String(args.quoteSymbol));
      if (args.quantity) qs.set("quantity", String(args.quantity));
      if (args.holderTier) qs.set("holderTier", "1");
      return fetchVoluntasJson(`/api/quote/simulate?${qs.toString()}`, options);
    }

    case "voluntas_get_wallet_standing": {
      const wallet = String(args.wallet || "").trim();
      if (!/^0x[a-fA-F0-9]{40}$/.test(wallet)) {
        throw new Error("Invalid wallet parameter: expected 0x followed by 40 hex characters.");
      }
      return fetchVoluntasJson(
        `/api/token/standing?wallet=${encodeURIComponent(wallet)}`,
        options
      );
    }

    case "voluntas_list_otc_mandates": {
      const snap = await fetchVoluntasJson("/api/network", options);
      let agents = Array.isArray(snap.agents) ? snap.agents : [];
      if (args.side) {
        const s = String(args.side).toUpperCase();
        agents = agents.filter((a) => String(a.side).toUpperCase() === s);
      }
      if (args.baseSymbol) {
        const b = String(args.baseSymbol).trim().toUpperCase().replace(/^\$/, "");
        agents = agents.filter((a) => String(a.baseTokenSymbol).toUpperCase() === b);
      }
      return {
        chainId: 99901,
        network: "Elysium Mainnet",
        mandateCount: agents.length,
        mandates: agents,
        activeNegotiations: Array.isArray(snap.negotiations) ? snap.negotiations.length : 0,
        stats: snap.stats || {},
        fetchedAt: snap.fetchedAt,
      };
    }

    case "voluntas_get_governance_state": {
      const voter = args.voter ? String(args.voter).trim() : "";
      const qs = /^0x[a-fA-F0-9]{40}$/.test(voter)
        ? `?voter=${encodeURIComponent(voter)}`
        : "";
      return fetchVoluntasJson(`/api/governance${qs}`, options);
    }

    case "voluntas_calculate_escrow_fee": {
      return calculateEscrowFeeBreakdown({
        amountHuman: args.amountHuman,
        decimals: args.decimals ?? 6,
        feeBps: args.feeBps ?? 20,
        mode: args.mode || "from_gross",
      });
    }

    case "voluntas_build_rfq_link": {
      const url = buildRfqTicketLink({
        side: args.side,
        baseSymbol: args.baseSymbol,
        quoteSymbol: args.quoteSymbol,
        quantity: args.quantity,
        makerWallet: args.makerWallet,
        isPrivate: Boolean(args.isPrivate),
        origin: options.baseUrl || process.env.VOLUNTAS_API_URL || VOLUNTAS_DEFAULT_ORIGIN,
      });
      return {
        chainId: 99901,
        network: "Elysium Mainnet",
        rfqUrl: url,
      };
    }

    default:
      throw new Error(`Unknown MCP tool: ${name}`);
  }
}

export async function handleJsonRpcMessage(msg, options = {}) {
  if (!msg || typeof msg !== "object" || msg.jsonrpc !== "2.0") {
    return {
      jsonrpc: "2.0",
      id: msg?.id ?? null,
      error: { code: -32600, message: "Invalid JSON-RPC 2.0 request" },
    };
  }

  if (msg.method === "notifications/initialized" || msg.id === undefined) {
    return null;
  }

  switch (msg.method) {
    case "initialize":
      return {
        jsonrpc: "2.0",
        id: msg.id,
        result: {
          protocolVersion: PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: SERVER_INFO,
        },
      };

    case "ping":
      return { jsonrpc: "2.0", id: msg.id, result: {} };

    case "tools/list":
      return {
        jsonrpc: "2.0",
        id: msg.id,
        result: { tools: MCP_TOOLS },
      };

    case "tools/call": {
      const toolName = msg.params?.name;
      const toolArgs = msg.params?.arguments || {};
      try {
        const payload = await executeVoluntasTool(toolName, toolArgs, options);
        return {
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
            isError: false,
          },
        };
      } catch (err) {
        return {
          jsonrpc: "2.0",
          id: msg.id,
          result: {
            content: [
              {
                type: "text",
                text: JSON.stringify({
                  error: err instanceof Error ? err.message : String(err),
                }),
              },
            ],
            isError: true,
          },
        };
      }
    }

    default:
      return {
        jsonrpc: "2.0",
        id: msg.id,
        error: { code: -32601, message: `Method not found: ${msg.method}` },
      };
  }
}

function isDirectCliExecution() {
  if (!process.argv[1]) return false;
  try {
    const entryReal = fs.realpathSync(path.resolve(process.argv[1]));
    const selfReal = fs.realpathSync(fileURLToPath(import.meta.url));
    return entryReal === selfReal;
  } catch {
    return false;
  }
}

if (isDirectCliExecution()) {
  const rl = readline.createInterface({
    input: process.stdin,
    terminal: false,
  });

  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    try {
      const parsed = JSON.parse(trimmed);
      const reply = await handleJsonRpcMessage(parsed);
      if (reply) {
        process.stdout.write(`${JSON.stringify(reply)}\n`);
      }
    } catch {
      process.stdout.write(
        `${JSON.stringify({
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        })}\n`
      );
    }
  });
}
