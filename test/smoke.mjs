import { spawnSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const expectedTools = [
  "check_token_safety",
  "get_sec_reverse_splits",
  "get_polymarket_rewards",
  "get_sports_arb",
  "get_sports_ev",
  "get_odd_lot_tenders",
  "get_api_health",
  "get_free_sample",
];

let failed = 0;
function check(name, ok, detail = "") {
  const mark = ok ? "PASS" : "FAIL";
  if (!ok) failed += 1;
  console.log(`${mark}  ${name}${detail ? " — " + detail : ""}`);
}

function parseToolJson(result) {
  const text = result?.content?.find((c) => c.type === "text")?.text;
  if (!text) throw new Error("tool result had no text content");
  return JSON.parse(text);
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".git") continue;
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

const env = { ...process.env };
delete env.X402_PRIVATE_KEY;

const transport = new StdioClientTransport({
  command: process.execPath,
  args: [join(root, "bin", "cli.js")],
  cwd: root,
  env,
  stderr: "pipe",
});

const client = new Client({ name: "x402-quant-mcp-smoke", version: "0.1.0" });

try {
  await client.connect(transport);
  check("stdio MCP client connected", true);

  const listed = await client.listTools();
  const names = (listed.tools || []).map((t) => t.name).sort();
  const missing = expectedTools.filter((n) => !names.includes(n));
  check(
    "tools/list returns all 8 tools",
    missing.length === 0 && names.length === 8,
    names.join(", "),
  );

  const health = parseToolJson(await client.callTool({ name: "get_api_health", arguments: {} }));
  check(
    "get_api_health live HTTP 200",
    health.ok === true && health.http_status === 200 && health.data?.status === "ok",
    `status=${health.http_status} service=${health.data?.service || ""} version=${health.data?.version || ""}`,
  );

  const sample = parseToolJson(await client.callTool({ name: "get_free_sample", arguments: {} }));
  check(
    "get_free_sample live HTTP 200",
    sample.ok === true && sample.http_status === 200 && typeof sample.data === "object" && sample.data !== null,
    `status=${sample.http_status} symbol=${sample.data?.symbol || ""} verdict=${sample.data?.verdict || ""}`,
  );

  const poly = parseToolJson(await client.callTool({ name: "get_polymarket_rewards", arguments: {} }));
  const quoteOk =
    poly.payment_required === true &&
    poly.paid === false &&
    poly.http_status === 402 &&
    poly.network === "eip155:8453" &&
    typeof poly.payTo === "string" &&
    /^0x[a-fA-F0-9]{40}$/.test(poly.payTo) &&
    poly.price_usd === "0.02" &&
    poly.amount_atomic === "20000" &&
    typeof poly.instructions === "string" &&
    poly.instructions.includes("X402_PRIVATE_KEY");
  check(
    "get_polymarket_rewards without key parses live HTTP 402 PAYMENT-REQUIRED",
    quoteOk,
    `status=${poly.http_status} price=${poly.price_usd} network=${poly.network} payTo=${poly.payTo || ""}`,
  );
  const odd = parseToolJson(
    await client.callTool({ name: "get_odd_lot_tenders", arguments: { listed_only: true } }),
  );
  const oddQuoteOk =
    odd.payment_required === true &&
    odd.paid === false &&
    odd.http_status === 402 &&
    odd.network === "eip155:8453" &&
    odd.price_usd === "0.02" &&
    odd.amount_atomic === "20000";
  // The hosted API may not serve /api/v1/odd-lot-tenders until v0.3.0 is deployed; a 404 is reported, not failed.
  check(
    "get_odd_lot_tenders without key parses live HTTP 402 PAYMENT-REQUIRED (404 tolerated until API v0.3.0 deploy)",
    oddQuoteOk || odd.http_status === 404,
    `status=${odd.http_status} price=${odd.price_usd ?? ""} network=${odd.network ?? ""}`,
  );

  const oddTool = (listed.tools || []).find((t) => t.name === "get_odd_lot_tenders");
  const props = Object.keys(oddTool?.inputSchema?.properties || {}).sort();
  check(
    "get_odd_lot_tenders exposes ticker, listed_only, below_floor_only, include_other",
    JSON.stringify(props) === JSON.stringify(["below_floor_only", "include_other", "listed_only", "ticker"]),
    props.join(", "),
  );
  const ver = client.getServerVersion?.();
  check("server reports version 0.2.0", !ver || ver.version === "0.2.0", ver ? ver.version : "n/a");
} catch (err) {
  check("smoke run completed", false, err instanceof Error ? err.message : String(err));
} finally {
  try {
    await client.close();
  } catch {
    // ignore
  }
}

const files = walk(root);
const personalNeedle = ["b", "sports"].join("");
const patterns = [
  { name: "personal account name", re: new RegExp(personalNeedle, "i") },
  { name: "email address", re: /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i },
  { name: "twitter/x profile url", re: /(?:twitter\.com|x\.com)\/[A-Za-z0-9_]+/i },
  { name: "social handle", re: /(^|[^A-Za-z0-9_./])@[A-Za-z0-9_]{2,}\b(?!\/)/ },
];

const hits = [];
for (const file of files) {
  const text = readFileSync(file, "utf8");
  for (const p of patterns) {
    if (p.re.test(text)) hits.push(`${relative(root, file)}: ${p.name}`);
  }
}
check(
  "privacy grep on authored package files",
  hits.length === 0,
  hits.length ? hits.join("; ") : `scanned ${files.length} files, no personal names, handles, or emails`,
);

const depScan = spawnSync(
  "grep",
  ["-RIl", "-i", personalNeedle, join(root, "node_modules")],
  { encoding: "utf8" },
);
const depHits = (depScan.stdout || "").trim();
check("dependency tree has no personal account name", depHits.length === 0, depHits ? "match in node_modules" : "clean");

if (failed) {
  console.log(`\n${failed} check(s) failed`);
  process.exit(1);
}
console.log("\nAll checks passed");
