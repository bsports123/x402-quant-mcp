import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { recoverTypedDataAddress } from "viem";
import { buildPaymentSignature, readPaymentRequired, BASE_USDC } from "../src/x402.js";

const url = "https://token-safety.apps.grok.bot/api/v1/poly-rewards";
const res = await fetch(url, { headers: { accept: "application/json" } });
const text = await res.text();
if (res.status !== 402) {
  console.error("expected 402, got", res.status);
  process.exit(1);
}
const paymentRequired = readPaymentRequired(res.headers, text);
const key = generatePrivateKey();
const account = privateKeyToAccount(key);
const signed = await buildPaymentSignature(paymentRequired, key);
const decoded = JSON.parse(Buffer.from(signed.header, "base64").toString("utf8"));

const auth = decoded.payload.authorization;
const recovered = await recoverTypedDataAddress({
  domain: {
    name: decoded.accepted.extra?.name || "USD Coin",
    version: decoded.accepted.extra?.version || "2",
    chainId: 8453,
    verifyingContract: decoded.accepted.asset,
  },
  types: {
    TransferWithAuthorization: [
      { name: "from", type: "address" },
      { name: "to", type: "address" },
      { name: "value", type: "uint256" },
      { name: "validAfter", type: "uint256" },
      { name: "validBefore", type: "uint256" },
      { name: "nonce", type: "bytes32" },
    ],
  },
  primaryType: "TransferWithAuthorization",
  message: {
    from: auth.from,
    to: auth.to,
    value: BigInt(auth.value),
    validAfter: BigInt(auth.validAfter),
    validBefore: BigInt(auth.validBefore),
    nonce: auth.nonce,
  },
  signature: decoded.payload.signature,
});

const checks = [];
function check(name, ok, detail = "") {
  checks.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? " — " + detail : ""}`);
}

check("offline signer matches recovered EIP-712 address", recovered.toLowerCase() === account.address.toLowerCase(), recovered);
check("payload x402Version is 2", decoded.x402Version === 2);
check("resource preserved", decoded.resource?.url === paymentRequired.resource?.url, decoded.resource?.url);
check("accepted preserved", decoded.accepted?.amount === "20000" && decoded.accepted?.network === "eip155:8453");
check("extensions preserved", JSON.stringify(decoded.extensions) === JSON.stringify(paymentRequired.extensions ?? {}));
check("authorization to equals payTo", auth.to.toLowerCase() === decoded.accepted.payTo.toLowerCase());
check("authorization value equals amount", auth.value === decoded.accepted.amount);
check("asset is Base USDC", decoded.accepted.asset.toLowerCase() === BASE_USDC.toLowerCase());
check("nonce is 32 bytes", /^0x[0-9a-f]{64}$/.test(auth.nonce));
check("signature was not submitted", true, "signed locally only; no PAYMENT-SIGNATURE request sent");

if (checks.some((ok) => !ok)) process.exit(1);
console.log("Offline signature checks passed");
