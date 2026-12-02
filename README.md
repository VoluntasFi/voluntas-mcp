# `@voluntasfi/mcp-server`

Zero-dependency, strictly read-only Model Context Protocol (`MCP`, `2024-11-05`) JSON-RPC 2.0 stdio server for **Voluntas** ([https://voluntas.trade](https://voluntas.trade)) on **Elysium Mainnet** (`Chain ID 99901`).

## Exposed Read-Only Tools (7)

1. `voluntas_get_spot_prices`: Live Hyperliquid `HYPE` and Elysium DEX USD spot prices, 24h volumes, and AMM pool liquidity across `HYPE`, `WHYPE`, `USDC`, `KNTQ`, `MONTRA`, `VOLTA`, `PERP`, `BLOB`, `AGORA`, and custom `0x` ERC-20 addresses.
2. `voluntas_simulate_otc_quote`: Deterministic zero-slippage OTC vs Elysium AMM pool impact simulator returning exact `BigInt` protocol fees (`20 bps` standard / `10 bps` `$VLNT` holder), seller net proceeds, AMM slippage loss, USD savings, and a shareable `/rfq` link.
3. `voluntas_get_wallet_standing`: Live on-chain Elysium Mainnet (`99901`) RPC inspection of block height, Native `HYPE`, Bridged `USDC`, and `$VLNT` balances plus fee tier (`20 bps` vs `10 bps`), agent slot limit (`3` vs `10`), and governance voting eligibility.
4. `voluntas_list_otc_mandates`: Query active sanitized public OTC mandates and ongoing bilateral negotiations (private reservation limits remain isolated server-side).
5. `voluntas_get_governance_state`: Inspect active `$VLNT` governance proposals (`VIP-01`, `VIP-02`, `VIP-03`), quorum progress, and signed EIP-191 ballot receipts.
6. `voluntas_calculate_escrow_fee`: Pure local `BigInt` escrow fee & net-floor calculator matching `VoluntasEscrow.sol` bit-for-bit (`MAX_FEE_BPS = 50`).
7. `voluntas_build_rfq_link`: Pure local builder for canonical shareable `/rfq` block trade URLs.

## Running & MCP Client Configuration

Run directly from GitHub with Node.js 20+:

```bash
npx github:VoluntasFi/voluntas-mcp
```

Or add to Cursor (`.cursor/mcp.json`) or Claude Desktop (`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "voluntas": {
      "command": "npx",
      "args": ["-y", "github:VoluntasFi/voluntas-mcp"]
    }
  }
}
```

## Security Invariants

- Every tool carries `readOnlyHint: true` and `destructiveHint: false`.
- Zero private key access, zero wallet custody, zero token approval or spend authority, and zero exposure of private mandate reservation prices.

## Live Surfaces

- Terminal: `https://voluntas.trade`
- OpenAPI 3.1 Specification: `https://voluntas.trade/openapi.json`
- Release Changelog & Atom Feed: `https://voluntas.trade/changelog` · `https://voluntas.trade/feed.xml`
- Elysium Block Explorer: `https://elysium.kinetiq.xyz`

## License

MIT
