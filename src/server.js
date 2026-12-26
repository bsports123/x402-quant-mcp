import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { callFree, callPaid } from "./x402.js";

function asToolResult(payload) {
  return {
    content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
    isError: payload?.ok === false && payload?.payment_required !== true,
  };
}

async function run(fn) {
  try {
    return asToolResult(await fn());
  } catch (err) {
    return asToolResult({
      ok: false,
      error: err instanceof Error ? err.message : "request failed",
    });
  }
}

export function createServer() {
  const server = new McpServer({
    name: "x402-quant-mcp",
    version: "0.2.0",
    title: "Quant x402 Intelligence",
  });

  server.registerTool(
    "check_token_safety",
    {
      title: "Check token safety",
      description:
        "Token safety and rug check for a Base or Solana token. Returns SAFE, CAUTION, HIGH_RISK, or RUG_LIKELY, a rug risk score, honeypot/tax/mint/freeze checks, liquidity, and empirical survival. Paid: $0.01 USDC on Base via x402 v2. Set X402_PRIVATE_KEY to pay automatically.",
      inputSchema: {
        chain: z.enum(["base", "solana"]).default("base").describe("Chain the token lives on: base or solana."),
        address: z.string().min(1).describe("Base 0x token contract or Solana base58 mint address."),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ chain, address }) => {
      const params = new URLSearchParams({
        chain: chain || "base",
        address: String(address).trim(),
      });
      return run(() => callPaid(`/api/v1/verdict?${params.toString()}`));
    },
  );

  server.registerTool(
    "get_sec_reverse_splits",
    {
      title: "SEC reverse-split feed",
      description:
        "Live SEC EDGAR reverse stock split feed: recent 8-K, DEF 14A, and 6-K filings that mention reverse splits and fractional-share round-ups. Paid: $0.05 USDC on Base via x402 v2. Set X402_PRIVATE_KEY to pay automatically.",
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => run(() => callPaid("/api/v1/rsa-splits")),
  );

  server.registerTool(
    "get_polymarket_rewards",
    {
      title: "Polymarket liquidity rewards",
      description:
        "Live Polymarket liquidity-rewards feed for small accounts: markets where a $50 quote can clear the $1.00/day UTC payout cliff, ranked by estimated daily reward. Paid: $0.02 USDC on Base via x402 v2. Set X402_PRIVATE_KEY to pay automatically.",
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => run(() => callPaid("/api/v1/poly-rewards")),
  );

  server.registerTool(
    "get_sports_arb",
    {
      title: "Kalshi vs Polymarket sports prices",
      description:
        "Matched Kalshi and Polymarket sports games with implied prices and cross-venue sports arbitrage edge. Paid: $0.02 USDC on Base via x402 v2. Set X402_PRIVATE_KEY to pay automatically.",
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => run(() => callPaid("/api/v1/sports-arb")),
  );

  server.registerTool(
    "get_sports_ev",
    {
      title: "12-book sports +EV signals",
      description:
        "12-book, multi-sport odds scan with Pinnacle no-vig fair prices as the benchmark: +EV bets, cross-book arbitrage and middles on moneylines, spreads, totals and player props, ranked clean-first (no safety flags) then by edge, with every flag explained. Optional filters: kind, sport, league, book, clean_only, desk_gates_only, min_edge, limit. Research signals, paper-tested only. Paid: $0.02 USDC on Base via x402 v2. Set X402_PRIVATE_KEY to pay automatically.",
      inputSchema: {
        kind: z.enum(["all", "ev", "arb", "middle"]).optional().describe("Signal type. Default all."),
        sport: z.string().optional().describe("Sport, e.g. soccer, football, basketball, hockey."),
        league: z.string().optional().describe("League, e.g. NFL, NBA."),
        book: z.string().optional().describe("Only signals with a leg on this book, e.g. fanduel, kalshi."),
        clean_only: z.boolean().optional().describe("Only signals with no safety flags."),
        desk_gates_only: z.boolean().optional().describe("Only signals passing the paper desk's snapshot gates."),
        min_edge: z.number().optional().describe("Minimum edge, e.g. 0.02 for 2%."),
        limit: z.number().int().min(1).max(500).optional().describe("Max signals per list."),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      const params = new URLSearchParams();
      for (const k of ["kind", "sport", "league", "book", "clean_only", "desk_gates_only", "min_edge", "limit"]) {
        const v = args?.[k];
        if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
      }
      const qs = params.toString();
      return run(() => callPaid(`/api/v1/sports-ev${qs ? `?${qs}` : ""}`));
    },
  );

  server.registerTool(
    "get_odd_lot_tenders",
    {
      title: "SEC odd-lot tender offers",
      description:
        "Live SEC EDGAR tender offers (SC TO-I / SC TO-T) whose filing text explicitly gives odd-lot holders (fewer than 100 shares) who tender all their shares priority over other holders: ticker, company, offer floor/range, expiration in ET with countdown, live price, spread to the floor, the verbatim SEC priority quote and the exact EDGAR filing URL. Optional filters: ticker, listed_only, below_floor_only, include_other. Research only, not financial advice. Paid: $0.02 USDC on Base via x402 v2. Set X402_PRIVATE_KEY to pay automatically.",
      inputSchema: {
        ticker: z.string().optional().describe("Filter by ticker, e.g. SEER."),
        listed_only: z.boolean().optional().describe("Only offers with an exchange-listed ticker."),
        below_floor_only: z.boolean().optional().describe("Only offers whose live price is below the tender floor."),
        include_other: z.boolean().optional().describe("Also return other offers with odd-lot language (needs review, no priority, expired)."),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async (args) => {
      const params = new URLSearchParams();
      for (const k of ["ticker", "listed_only", "below_floor_only", "include_other"]) {
        const v = args?.[k];
        if (v !== undefined && v !== null && v !== "") params.set(k, String(v));
      }
      const qs = params.toString();
      return run(() => callPaid(`/api/v1/odd-lot-tenders${qs ? `?${qs}` : ""}`));
    },
  );

  server.registerTool(
    "get_api_health",
    {
      title: "API health",
      description:
        "Free health check for the Quant x402 Intelligence API, including version, facilitator, prices, and payout network. No payment required.",
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => run(() => callFree("/health")),
  );

  server.registerTool(
    "get_free_sample",
    {
      title: "Free token-safety sample",
      description:
        "Free sample token-safety verdict (Aerodrome AERO on Base) so an agent can inspect the paid response shape before paying. No payment required.",
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => run(() => callFree("/api/v1/sample")),
  );

  return server;
}

export async function startStdioServer() {
  const server = createServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
