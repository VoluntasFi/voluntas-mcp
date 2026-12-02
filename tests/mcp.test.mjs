import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  MCP_TOOLS,
  executeVoluntasTool,
  handleJsonRpcMessage,
} from "../src/server.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverPath = path.join(__dirname, "..", "src", "server.mjs");

test("all 7 MCP tools enforce strict read-only non-destructive annotations", () => {
  assert.equal(MCP_TOOLS.length, 7);
  for (const t of MCP_TOOLS) {
    assert.equal(t.annotations.readOnlyHint, true, `${t.name} must be readOnlyHint=true`);
    assert.equal(
      t.annotations.destructiveHint,
      false,
      `${t.name} must be destructiveHint=false`
    );
  }
});

test("local voluntas_calculate_escrow_fee computes exact BigInt fee & seller net", async () => {
  const fromGross = await executeVoluntasTool("voluntas_calculate_escrow_fee", {
    amountHuman: "5000",
    decimals: 6,
    feeBps: 20,
    mode: "from_gross",
  });
  assert.equal(fromGross.protocolFeeHuman, "10");
  assert.equal(fromGross.sellerNetHuman, "4990");

  const forNet = await executeVoluntasTool("voluntas_calculate_escrow_fee", {
    amountHuman: "5000",
    decimals: 6,
    feeBps: 10,
    mode: "for_seller_net",
  });
  assert.ok(BigInt(forNet.sellerNetRaw) >= 5_000_000_000n);
});

test("local voluntas_build_rfq_link generates canonical Elysium RFQ URL", async () => {
  const res = await executeVoluntasTool("voluntas_build_rfq_link", {
    side: "SELL",
    baseSymbol: "HYPE",
    quoteSymbol: "USDC",
    quantity: "250",
  });
  assert.equal(res.chainId, 99901);
  assert.equal(res.rfqUrl, "https://voluntas.trade/rfq?side=SELL&base=HYPE&quote=USDC&qty=250");
});

test("API-backed MCP tools handle mocked Voluntas Edge responses accurately", async () => {
  const mockFetch = async (url) => {
    const u = String(url);
    if (u.includes("/api/spot")) {
      return new Response(
        JSON.stringify({
          pricesUsd: { HYPE: 65.5, USDC: 1, MONTRA: 0.024 },
          hypeSpotUsd: 65.5,
          source: "elysium-dex",
          updatedAt: "2026-12-02T12:00:00.000Z",
        }),
        { status: 200 }
      );
    }
    if (u.includes("/api/token/standing")) {
      return new Response(
        JSON.stringify({
          walletAddress: "0x1111111111111111111111111111111111111111",
          chainId: 99901,
          network: "Elysium Mainnet",
          tier: "holder",
          feeBps: 10,
          agentSlotLimit: 10,
          governanceEligible: true,
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ agents: [], negotiations: [], stats: {} }), {
      status: 200,
    });
  };

  const spot = await executeVoluntasTool(
    "voluntas_get_spot_prices",
    {},
    { fetchImpl: mockFetch }
  );
  assert.equal(spot.hypeSpotUsd, 65.5);

  const standing = await executeVoluntasTool(
    "voluntas_get_wallet_standing",
    { wallet: "0x1111111111111111111111111111111111111111" },
    { fetchImpl: mockFetch }
  );
  assert.equal(standing.tier, "holder");
  assert.equal(standing.feeBps, 10);

  const errReply = await handleJsonRpcMessage({
    jsonrpc: "2.0",
    id: 99,
    method: "tools/call",
    params: { name: "voluntas_get_wallet_standing", arguments: { wallet: "bad" } },
  });
  assert.equal(errReply.result.isError, true);
});

test("stdio JSON-RPC 2.0 server responds to initialize, tools/list, and tools/call", async () => {
  const child = spawn(process.execPath, [serverPath], {
    stdio: ["pipe", "pipe", "pipe"],
  });

  const lines = [];
  let buffer = "";
  child.stdout.on("data", (chunk) => {
    buffer += chunk.toString("utf8");
    let nl;
    while ((nl = buffer.indexOf("\n")) >= 0) {
      const line = buffer.slice(0, nl).trim();
      buffer = buffer.slice(nl + 1);
      if (line) lines.push(JSON.parse(line));
    }
  });

  child.stdin.write(
    `${JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "test", version: "1.0" } },
    })}\n`
  );
  child.stdin.write(
    `${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`
  );
  child.stdin.write(
    `${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" })}\n`
  );
  child.stdin.write(
    `${JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: {
        name: "voluntas_calculate_escrow_fee",
        arguments: { amountHuman: "1000", decimals: 6, feeBps: 20 },
      },
    })}\n`
  );
  child.stdin.end();

  await new Promise((resolve, reject) => {
    child.on("exit", (code) => (code === 0 ? resolve() : reject(new Error(`Exit ${code}`))));
    child.on("error", reject);
  });

  assert.equal(lines.length, 3);
  assert.equal(lines[0].result.serverInfo.name, "voluntas-mcp");
  assert.equal(lines[1].result.tools.length, 7);
  const feeData = JSON.parse(lines[2].result.content[0].text);
  assert.equal(feeData.sellerNetHuman, "998");
});
