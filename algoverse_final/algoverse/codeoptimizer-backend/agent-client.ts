import "dotenv/config";
import { toClientAvmSigner, ExactAvmScheme } from "@x402/avm";
import { x402Client, x402HTTPClient } from "@x402/core/client";
import { decodePaymentResponseHeader } from "@x402/core/http";

export const TESTNET_NETWORK = "algorand:SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI=";
export const DEFAULT_AGENT_API_URL = process.env.AGENT_API_URL || `http://localhost:${process.env.PORT || 4022}`;

export type AgentEventName =
  | "agent_decision"
  | "adoption_decision"
  | "request_sent"
  | "payment_required"
  | "payment_policy_approved"
  | "payment_signed"
  | "payment_submitted"
  | "payment_verified"
  | "settlement_confirmed"
  | "retrying"
  | "report_received"
  | "error";

export interface AgentEvent {
  name: AgentEventName;
  detail?: string;
  timestamp: string;
}

export interface AgentPaymentReceipt {
  success?: boolean;
  transaction?: string;
  network?: string;
  payer?: string;
  amount?: string;
  [key: string]: unknown;
}

export interface AgentOptimizeResult {
  report: unknown;
  receipt: AgentPaymentReceipt | null;
  payment: {
    amount: string;
    network: string;
    payTo: string;
  };
  events: AgentEvent[];
}

export interface AgentClientOptions {
  apiBaseUrl?: string;
  privateKey?: string;
  maxPaymentAtomic?: bigint;
  expectedNetwork?: string;
  expectedPayTo?: string;
  onEvent?: (event: AgentEvent) => void;
}

function emit(events: AgentEvent[], options: AgentClientOptions, name: AgentEventName, detail?: string) {
  const event = { name, detail, timestamp: new Date().toISOString() };
  events.push(event);
  options.onEvent?.(event);
}

function requirePrivateKey(options: AgentClientOptions): string {
  const key = options.privateKey || process.env.AGENT_PRIVATE_KEY || process.env.AVM_PRIVATE_KEY;
  if (!key) throw new Error("Missing AGENT_PRIVATE_KEY (or AVM_PRIVATE_KEY) for autonomous payment signing.");
  return key;
}

function parseAtomicAmount(value: unknown): bigint | null {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  if (typeof value === "string" && /^\d+$/.test(value)) return BigInt(value);
  return null;
}

export function createAgentClient(options: AgentClientOptions = {}) {
  const privateKey = requirePrivateKey(options);
  const signer = toClientAvmSigner(privateKey);
  const client = new x402Client();
  const expectedNetwork = options.expectedNetwork || TESTNET_NETWORK;
  client.register(expectedNetwork, new ExactAvmScheme(signer));
  const httpClient = new x402HTTPClient(client);
  const apiBaseUrl = (options.apiBaseUrl || DEFAULT_AGENT_API_URL).replace(/\/$/, "");
  const maxPaymentAtomic = options.maxPaymentAtomic ?? BigInt(process.env.AGENT_MAX_PAYMENT_ATOMIC || "10000");

  return {
    async optimize(code: string): Promise<AgentOptimizeResult> {
      const events: AgentEvent[] = [];
      const url = `${apiBaseUrl}/api/optimize`;
      const requestInit: RequestInit = {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      };

      try {
        emit(events, options, "request_sent", `POST ${url}`);

        const initialResponse = await fetch(url, requestInit);
        if (initialResponse.status !== 402) {
          const body = await initialResponse.json().catch(() => ({}));
          if (!initialResponse.ok) throw new Error(`Optimizer API returned ${initialResponse.status}`);
          emit(events, options, "report_received", "No payment challenge was returned.");
          return {
            report: body,
            receipt: null,
            payment: { amount: "$0.00", network: expectedNetwork, payTo: options.expectedPayTo || "" },
            events,
          };
        }

        const paymentRequired = httpClient.getPaymentRequiredResponse(
          (name) => initialResponse.headers.get(name),
        );
        const accepted = Array.isArray(paymentRequired.accepts)
          ? paymentRequired.accepts[0]
          : paymentRequired.accepts;
        const amountAtomic = parseAtomicAmount(accepted?.amount);
        const network = accepted?.network || expectedNetwork;
        const payTo = accepted?.payTo || "";
        if (network !== expectedNetwork) throw new Error(`Unexpected payment network: ${network}`);
        if (options.expectedPayTo && payTo !== options.expectedPayTo) {
          throw new Error("Payment recipient does not match the configured policy.");
        }
        if (amountAtomic !== null && amountAtomic > maxPaymentAtomic) {
          throw new Error(`Payment exceeds agent spending limit (${maxPaymentAtomic.toString()} atomic units).`);
        }

        const displayAmount = amountAtomic !== null ? amountAtomic.toString() : "$0.01";
        emit(events, options, "payment_required", `402 Payment Required · ${displayAmount} atomic units · ${network}`);
        emit(events, options, "payment_policy_approved", `Policy accepted · max ${maxPaymentAtomic.toString()} atomic units`);

        const paymentPayload = await client.createPaymentPayload(paymentRequired);
        emit(events, options, "payment_signed", "x402 payment payload signed by agent wallet");
        const paymentHeaders = httpClient.encodePaymentSignatureHeader(paymentPayload);
        emit(events, options, "payment_submitted", "Submitting signed payment with request retry");

        const retryRequest = new Request(url, requestInit);
        for (const [key, value] of Object.entries(paymentHeaders)) {
          retryRequest.headers.set(key, value);
        }
        retryRequest.headers.set("Access-Control-Expose-Headers", "PAYMENT-RESPONSE,X-PAYMENT-RESPONSE");
        emit(events, options, "retrying", "Retrying the original request with x402 payment proof");

        const paidResponse = await fetch(retryRequest);
        const receiptHeader = paidResponse.headers.get("PAYMENT-RESPONSE") || paidResponse.headers.get("X-PAYMENT-RESPONSE");
        const receipt = receiptHeader ? decodePaymentResponseHeader(receiptHeader) as AgentPaymentReceipt : null;

        if (receipt?.success === false) {
          throw new Error(`Settlement failed${receipt.errorMessage ? `: ${receipt.errorMessage}` : ""}`);
        }
        if (receipt?.success) {
          emit(events, options, "payment_verified", "Facilitator payment verification succeeded");
          emit(events, options, "settlement_confirmed", receipt.transaction ? `Algorand settlement confirmed · ${receipt.transaction}` : "Algorand settlement confirmed");
        }

        const body = await paidResponse.json().catch(() => ({}));
        if (!paidResponse.ok) {
          throw new Error(`Paid optimizer request failed with HTTP ${paidResponse.status}`);
        }
        emit(events, options, "report_received", "Optimization report returned by the paid endpoint");

        return {
          report: body,
          receipt,
          payment: { amount: amountAtomic !== null ? amountAtomic.toString() : "$0.01", network, payTo },
          events,
        };
      } catch (error) {
        emit(events, options, "error", error instanceof Error ? error.message : String(error));
        throw error;
      }
    },
  };
}