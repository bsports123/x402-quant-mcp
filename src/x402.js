import { privateKeyToAccount } from "viem/accounts";
import { getAddress, isHex } from "viem";

// Optional override for local testing only; defaults to the live hosted API.
export const API_BASE = (process.env.X402_API_BASE || "https://token-safety.apps.grok.bot").replace(/\/+$/, "");
export const BASE_CHAIN_ID = 8453;
export const BASE_USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
export const USDC_DECIMALS = 6;
// Refuse to auto-sign anything above $1.00 USDC unless the caller raises the cap.
export const DEFAULT_MAX_PAYMENT_ATOMIC = 1_000_000n;

const TRANSFER_WITH_AUTHORIZATION_TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
};

export function atomicToUsd(atomic) {
  const n = BigInt(atomic);
  const whole = n / 1_000_000n;
  const frac = (n % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

function decodeBase64Json(value) {
  if (!value || typeof value !== "string") return null;
  try {
    const json = Buffer.from(value.trim(), "base64").toString("utf8");
    return JSON.parse(json);
  } catch {
    return null;
  }
}

export function readPaymentRequired(headers, bodyText) {
  const header =
    headers.get("payment-required") ||
    headers.get("x-payment-required");
  const fromHeader = decodeBase64Json(header);
  if (fromHeader && typeof fromHeader === "object") return fromHeader;
  try {
    const body = JSON.parse(bodyText);
    if (body && typeof body === "object" && Array.isArray(body.accepts)) return body;
  } catch {
    // ignore
  }
  return null;
}

export function readSettlement(headers) {
  const header = headers.get("payment-response") || headers.get("x-payment-response");
  return decodeBase64Json(header);
}

function selectAccept(paymentRequired) {
  const accepts = Array.isArray(paymentRequired?.accepts) ? paymentRequired.accepts : [];
  return (
    accepts.find(
      (a) =>
        a &&
        a.scheme === "exact" &&
        a.network === "eip155:8453" &&
        typeof a.asset === "string" &&
        a.asset.toLowerCase() === BASE_USDC.toLowerCase(),
    ) || null
  );
}

function normalizePrivateKey(raw) {
  const key = String(raw || "").trim();
  if (!key) return null;
  const hex = key.startsWith("0x") ? key : `0x${key}`;
  if (!isHex(hex) || hex.length !== 66) {
    throw new Error("X402_PRIVATE_KEY must be a 32-byte hex private key");
  }
  return hex;
}

function randomNonce() {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return `0x${Buffer.from(bytes).toString("hex")}`;
}

function maxPaymentAtomic() {
  const raw = process.env.X402_MAX_PAYMENT_ATOMIC;
  if (!raw) return DEFAULT_MAX_PAYMENT_ATOMIC;
  try {
    const n = BigInt(raw);
    if (n <= 0n) return DEFAULT_MAX_PAYMENT_ATOMIC;
    return n;
  } catch {
    return DEFAULT_MAX_PAYMENT_ATOMIC;
  }
}

export async function buildPaymentSignature(paymentRequired, privateKey) {
  const accepted = selectAccept(paymentRequired);
  if (!accepted) {
    throw new Error("No exact Base USDC (eip155:8453) payment option was offered");
  }
  const amount = BigInt(accepted.amount);
  if (amount > maxPaymentAtomic()) {
    throw new Error(
      `Refusing to sign payment of ${accepted.amount} atomic USDC; cap is ${maxPaymentAtomic().toString()} (set X402_MAX_PAYMENT_ATOMIC to raise it)`,
    );
  }
  const account = privateKeyToAccount(privateKey);
  const now = Math.floor(Date.now() / 1000);
  const timeout = Number(accepted.maxTimeoutSeconds) > 0 ? Number(accepted.maxTimeoutSeconds) : 300;
  const authorization = {
    from: account.address,
    to: getAddress(accepted.payTo),
    value: amount.toString(),
    validAfter: String(now - 60),
    validBefore: String(now + timeout),
    nonce: randomNonce(),
  };
  const domainName = accepted.extra?.name || "USD Coin";
  const domainVersion = accepted.extra?.version || "2";
  const signature = await account.signTypedData({
    domain: {
      name: domainName,
      version: domainVersion,
      chainId: BASE_CHAIN_ID,
      verifyingContract: getAddress(accepted.asset),
    },
    types: TRANSFER_WITH_AUTHORIZATION_TYPES,
    primaryType: "TransferWithAuthorization",
    message: {
      from: authorization.from,
      to: authorization.to,
      value: amount,
      validAfter: BigInt(authorization.validAfter),
      validBefore: BigInt(authorization.validBefore),
      nonce: authorization.nonce,
    },
  });

  const paymentPayload = {
    x402Version: 2,
    resource: paymentRequired.resource,
    accepted,
    payload: {
      signature,
      authorization,
    },
    extensions: paymentRequired.extensions ?? {},
  };

  return {
    header: Buffer.from(JSON.stringify(paymentPayload), "utf8").toString("base64"),
    paymentPayload,
    payer: account.address,
  };
}

function paymentInstructions(paymentRequired, url) {
  const accepted = selectAccept(paymentRequired) || paymentRequired?.accepts?.[0] || {};
  const amount = accepted.amount != null ? String(accepted.amount) : null;
  return {
    ok: false,
    payment_required: true,
    paid: false,
    http_status: 402,
    protocol: "x402 v2",
    price_usd: amount ? atomicToUsd(amount) : null,
    amount_atomic: amount,
    network: accepted.network || "eip155:8453",
    asset: accepted.asset || BASE_USDC,
    asset_symbol: "USDC",
    payTo: accepted.payTo || null,
    scheme: accepted.scheme || "exact",
    maxTimeoutSeconds: accepted.maxTimeoutSeconds ?? null,
    resource: paymentRequired?.resource?.url || url,
    description: paymentRequired?.resource?.description || null,
    instructions:
      "This tool calls a paid x402 v2 endpoint. Set X402_PRIVATE_KEY to the hex private key of a wallet that holds USDC on Base (eip155:8453). No ETH is needed for gas: the facilitator settles the EIP-3009 transfer. Then call the tool again. Alternatively, call the endpoint directly with any x402 v2 client: request it, read the PAYMENT-REQUIRED header, sign an EIP-3009 TransferWithAuthorization for accepts[0], and retry with header PAYMENT-SIGNATURE set to base64(PaymentPayload).",
    direct_call: url,
    discovery: {
      well_known_x402: `${API_BASE}/.well-known/x402`,
      openapi: `${API_BASE}/openapi.json`,
      llms_txt: `${API_BASE}/llms.txt`,
      free_sample: `${API_BASE}/api/v1/sample`,
    },
  };
}

async function fetchJson(url, headers = {}) {
  const res = await fetch(url, {
    method: "GET",
    headers: {
      accept: "application/json",
      "user-agent": "x402-quant-mcp/0.1.0",
      ...headers,
    },
    signal: AbortSignal.timeout(60_000),
  });
  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  return { res, text, json };
}

export async function callFree(path) {
  const url = `${API_BASE}${path}`;
  const { res, text, json } = await fetchJson(url);
  return {
    ok: res.ok,
    paid: false,
    http_status: res.status,
    url,
    data: json ?? text,
  };
}

export async function callPaid(path) {
  const url = `${API_BASE}${path}`;
  const first = await fetchJson(url);

  if (first.res.status !== 402) {
    return {
      ok: first.res.ok,
      paid: false,
      http_status: first.res.status,
      url,
      data: first.json ?? first.text,
    };
  }

  const paymentRequired = readPaymentRequired(first.res.headers, first.text);
  if (!paymentRequired) {
    return {
      ok: false,
      payment_required: true,
      paid: false,
      http_status: 402,
      url,
      error: "HTTP 402 received but PAYMENT-REQUIRED could not be decoded",
      body: first.json ?? first.text,
    };
  }

  const rawKey = process.env.X402_PRIVATE_KEY;
  if (!rawKey || !String(rawKey).trim()) {
    return { ...paymentInstructions(paymentRequired, url), url };
  }

  let privateKey;
  try {
    privateKey = normalizePrivateKey(rawKey);
  } catch (err) {
    return {
      ...paymentInstructions(paymentRequired, url),
      url,
      error: err instanceof Error ? err.message : "Invalid X402_PRIVATE_KEY",
    };
  }

  let signed;
  try {
    signed = await buildPaymentSignature(paymentRequired, privateKey);
  } catch (err) {
    return {
      ...paymentInstructions(paymentRequired, url),
      url,
      error: err instanceof Error ? err.message : "Failed to sign x402 payment",
    };
  }

  const paid = await fetchJson(url, { "PAYMENT-SIGNATURE": signed.header });
  const settlement = readSettlement(paid.res.headers);
  const transaction = settlement?.transaction || null;

  if (!paid.res.ok) {
    return {
      ok: false,
      paid: false,
      payment_required: paid.res.status === 402,
      http_status: paid.res.status,
      url,
      payer: signed.payer,
      settlement,
      transaction,
      error: settlement?.errorReason || paid.json?.error || "Paid request was not successful",
      data: paid.json ?? paid.text,
    };
  }

  return {
    ok: true,
    paid: true,
    http_status: paid.res.status,
    url,
    payer: signed.payer,
    settlement,
    transaction,
    settlement_tx: transaction,
    data: paid.json ?? paid.text,
  };
}
