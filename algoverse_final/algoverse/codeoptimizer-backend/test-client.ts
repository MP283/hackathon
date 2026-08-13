import "dotenv/config";
import { toClientAvmSigner, ExactAvmScheme } from "@x402/avm";
import { x402Client } from "@x402/core/client";
import { wrapFetchWithPayment } from "@x402/fetch";

const AVM_PRIVATE_KEY = process.env.AVM_PRIVATE_KEY!;
// Hardcoded to avoid a truncation issue seen with the imported constant
const TESTNET_NETWORK = "algorand:SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI=";

const signer = toClientAvmSigner(AVM_PRIVATE_KEY);
const client = new x402Client();
client.register(TESTNET_NETWORK, new ExactAvmScheme(signer));

const fetchWithPayment = wrapFetchWithPayment(fetch, client);

async function main() {
  const response = await fetchWithPayment("http://localhost:4022/api/optimize", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ code: "int 1\nint 1\n+\nreturn" }),
  });

  console.log("Status:", response.status);

  const data = await response.json();
  console.log("Body:", JSON.stringify(data, null, 2));

  // Check for a 402-style rejection reason
  const paymentRequiredHeader = response.headers.get("payment-required");
  if (paymentRequiredHeader) {
    const decoded = Buffer.from(paymentRequiredHeader, "base64").toString("utf-8");
    console.log("Decoded payment-required (rejection reason):", decoded);
  }

  // Check for a successful settlement receipt
  const paymentResponseHeader = response.headers.get("payment-response");
  if (paymentResponseHeader) {
    const decoded = Buffer.from(paymentResponseHeader, "base64").toString("utf-8");
    console.log("Decoded settlement receipt:", decoded);
    const receipt = JSON.parse(decoded);
    console.log("✅ Transaction ID:", receipt.transaction);
  }
}

main().catch(console.error);