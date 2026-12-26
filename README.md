# x402-quant-mcp

[![Indexed on TensorBlock MCP Index](https://mcp-index.tensorblock.co/v1/servers/github-bsports123-x402-quant-mcp-cca78dbd/badge.svg)](https://www.tensorblock.co/mcp/servers/github-bsports123-x402-quant-mcp-cca78dbd)

**Quant x402 Intelligence** — a stdio [Model Context Protocol](https://modelcontextprotocol.io) server that lets AI agents call six pay-per-call intelligence feeds and two free endpoints on [https://token-safety.apps.grok.bot](https://token-safety.apps.grok.bot).

Paid calls use **x402 v2** and settle in **USDC on Base** (`eip155:8453`). The built-in client signs an EIP-3009 `TransferWithAuthorization` when `X402_PRIVATE_KEY` is set. No ETH is required for gas: the facilitator submits the transfer.

Not financial advice.

## Tools

| Tool | Endpoint | Price | What it returns |
| --- | --- | --- | --- |
| `check_token_safety` | `GET /api/v1/verdict?chain=base\|solana&address=...` | $0.01 USDC | Token safety / rug check: `SAFE`, `CAUTION`, `HIGH_RISK`, or `RUG_LIKELY`, rug risk score, honeypot, tax, mint/freeze authority, liquidity, empirical survival |
| `get_sec_reverse_splits` | `GET /api/v1/rsa-splits` | $0.05 USDC | Live SEC EDGAR reverse-split candidates from recent 8-K, DEF 14A, and 6-K filings |
| `get_polymarket_rewards` | `GET /api/v1/poly-rewards` | $0.02 USDC | Polymarket liquidity-reward markets where a $50 quote can clear the $1.00/day UTC payout cliff |
| `get_sports_arb` | `GET /api/v1/sports-arb` | $0.02 USDC | Matched Kalshi vs Polymarket sports games, implied prices, and cross-venue edge |
| `get_sports_ev` | `GET /api/v1/sports-ev` | $0.02 USDC | 12-book, multi-sport +EV, arbitrage and middle signals vs Pinnacle no-vig fair prices, ranked clean-first with every safety flag explained |
| `get_odd_lot_tenders` | `GET /api/v1/odd-lot-tenders` | $0.02 USDC | Live SEC EDGAR tender offers with verified odd-lot priority: ticker, company, offer floor/range, expiration (ET), live price, spread to the floor, verbatim SEC priority quote and filing URL. Filters: `ticker`, `listed_only`, `below_floor_only`, `include_other` |
| `get_api_health` | `GET /health` | Free | Service status, version, facilitator, and prices |
| `get_free_sample` | `GET /api/v1/sample` | Free | Sample token-safety verdict so an agent can inspect the response shape |

## Payment behavior

1. A paid tool requests the endpoint.
2. If the API answers **HTTP 402**, the server reads the base64 `PAYMENT-REQUIRED` header (x402 v2).
3. If `X402_PRIVATE_KEY` is set, it signs EIP-712 `TransferWithAuthorization` for Base USDC (`0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, domain name `USD Coin`, version `2`, chain id `8453`), retries with `PAYMENT-SIGNATURE`, and returns the JSON plus the settlement transaction hash from `PAYMENT-RESPONSE`.
4. If `X402_PRIVATE_KEY` is not set, it returns a structured payment quote: live price, network `eip155:8453`, `payTo`, and how to pay. Nothing is spent.

Optional safety cap: `X402_MAX_PAYMENT_ATOMIC` (default `1000000`, which is $1.00 USDC). The client refuses to sign a larger amount.

Use a dedicated wallet that holds only the USDC you are willing to spend. Never paste a private key into chat.

## Install and run

After the package is published to npm:

```bash
npx -y x402-quant-mcp
```

From a local checkout:

```bash
npm install
node bin/cli.js
```

### Cursor

`~/.cursor/mcp.json` or the project `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "x402-quant-mcp": {
      "command": "npx",
      "args": ["-y", "x402-quant-mcp"],
      "env": {
        "X402_PRIVATE_KEY": "0xYOUR_BASE_USDC_PRIVATE_KEY"
      }
    }
  }
}
```

Omit `env` if you only want free tools and payment quotes.

### Claude Desktop

`claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "x402-quant-mcp": {
      "command": "npx",
      "args": ["-y", "x402-quant-mcp"],
      "env": {
        "X402_PRIVATE_KEY": "0xYOUR_BASE_USDC_PRIVATE_KEY"
      }
    }
  }
}
```

### Windsurf

`~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "x402-quant-mcp": {
      "command": "npx",
      "args": ["-y", "x402-quant-mcp"],
      "env": {
        "X402_PRIVATE_KEY": "0xYOUR_BASE_USDC_PRIVATE_KEY"
      }
    }
  }
}
```

## Direct HTTP / x402

Agents that speak x402 can skip MCP and call the API directly.

- Discovery: [https://token-safety.apps.grok.bot/.well-known/x402](https://token-safety.apps.grok.bot/.well-known/x402)
- OpenAPI: [https://token-safety.apps.grok.bot/openapi.json](https://token-safety.apps.grok.bot/openapi.json)
- llms.txt: [https://token-safety.apps.grok.bot/llms.txt](https://token-safety.apps.grok.bot/llms.txt)
- Free sample: [https://token-safety.apps.grok.bot/api/v1/sample](https://token-safety.apps.grok.bot/api/v1/sample)
- Health: [https://token-safety.apps.grok.bot/health](https://token-safety.apps.grok.bot/health)

Unpaid request (returns HTTP 402 and a `PAYMENT-REQUIRED` header):

```bash
curl -i "https://token-safety.apps.grok.bot/api/v1/verdict?chain=base&address=0x940181a94A35A4569E4529A3CDfB74e38FD98631"
curl -i "https://token-safety.apps.grok.bot/api/v1/rsa-splits"
curl -i "https://token-safety.apps.grok.bot/api/v1/poly-rewards"
curl -i "https://token-safety.apps.grok.bot/api/v1/sports-arb"
```

Pay by signing an x402 v2 exact payment for `accepts[0]` and retrying with:

```http
PAYMENT-SIGNATURE: <base64 PaymentPayload>
```

## Search terms this server is for

token safety, rug check, honeypot check, Base token, Solana token, SEC EDGAR reverse split, Polymarket rewards, Polymarket liquidity rewards, Kalshi sports arbitrage, sports arbitrage, SEC tender offer, odd-lot tender offer, x402, Base USDC, MCP server, AI agent payments.

## Glama listing

[![bsports123/x402-quant-mcp MCP server](https://glama.ai/mcp/servers/bsports123/x402-quant-mcp/badges/score.svg)](https://glama.ai/mcp/servers/bsports123/x402-quant-mcp)

The Glama listing is where you can browse this server's tools, check its quality score, and try it online with the MCP Inspector before installing it.

## License

MIT

## v0.2.0

- Added `get_odd_lot_tenders` (paid, $0.02 USDC on Base), which calls `GET /api/v1/odd-lot-tenders` on API v0.3.0.
- Free human-readable tracker for the same data: `/odd-lots` on the API host.
