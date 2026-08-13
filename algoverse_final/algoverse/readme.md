# CodeOptimizer — Pay-Per-Use AI Code Optimization on Algorand

An x402-gated API that analyzes TEAL/PyTeal smart contract code and returns
an AI-generated optimization report — paid for per request, in testnet USDC,
settled instantly on Algorand. No subscriptions, no API keys, no billing
infrastructure: pay a few cents, get a report.

## The problem

Developers writing Algorand smart contracts (TEAL/PyTeal) often ship
inefficient code — redundant opcodes, unnecessary state reads, oversized
programs — that costs more in transaction fees than it should, and can even
hit Algorand's program-size limits. Manually auditing contracts for these
issues is tedious and easy to skip.

CodeOptimizer lets a developer paste their contract code and get back a
structured report of inefficiencies and suggested fixes — for a one-time
micro-fee, with no account or subscription required.

## Why blockchain (why not just Stripe)

Traditional payment processors are built for subscriptions and require
account setup, billing infrastructure, and per-transaction overhead that
makes sense at $10/month but not at $0.01/call. Algorand's sub-second
finality and near-zero fees make genuine pay-per-request micropayments
viable — a user (or an autonomous AI agent) can pay exact-cost-per-call,
verified on a public ledger, with no merchant account and no recurring
billing relationship. This is also what makes the service usable by
*other AI agents* transacting autonomously, not just human users with a
credit card.

## How it works — the x402 payment flow

1. **Challenge** — client requests `POST /api/optimize`; server responds
   `402 Payment Required` with a `payment-required` header describing the
   price ($0.01, testnet USDC), asset ID, and payee address.
2. **Sign** — client's Algorand wallet signs a payment transaction for the
   exact amount.
3. **Retry** — client resends the original request with the signed payment
   attached.
4. **Settle** — server forwards the payment to the GoPlausible facilitator,
   which verifies and settles it on-chain. Once confirmed, the server
   returns the optimization report, with the settlement receipt (including
   the on-chain **transaction ID**) attached via the `PAYMENT-RESPONSE`
   response header.

This whole exchange completes in well under a second thanks to Algorand's
finality.

## Tech stack

- **Backend**: Node.js, Hono, TypeScript
- **Payment protocol**: [x402](https://x402.org) — Algorand/AVM extension
  (`@x402/avm`, `@x402/hono`, `@x402/core`, `@x402/fetch`)
- **Facilitator**: [GoPlausible public facilitator](https://facilitator.goplausible.xyz)
  (payment verification & settlement, no self-hosted facilitator required)
- **Blockchain**: Algorand TestNet
- **Settlement asset**: USDC (testnet ASA ID `10458941`)
- **AI**: Groq (Llama 3.1 8B Instant)
- **Frontend**: React + Vite + Pera Wallet Connect
- **Agent client**: x402 AVM client with autonomous Algorand Testnet signing
- **Validation**: Algod TEAL compile validation

## Project structure

```
codeoptimizer-backend/
├── server.ts        # Hono server with x402 payment-gated /api/optimize route
├── test-client.ts   # Standalone script proving the full payment round-trip
├── optin.js         # One-time script to opt a test account into the USDC asset
├── .env              # Config: private key, payee address, facilitator URL (not committed)
└── package.json
```

## Setup & running locally

### 1. Prerequisites
- Node.js 18+
- An Algorand TestNet account with test ALGO (for fees) and test USDC
  (asset ID `10458941`) — see [Getting testnet funds](#getting-testnet-funds)
  below

### 2. Install dependencies
```bash
npm install
```

### 3. Configure environment
Create a `.env` file:
```
PORT=4022
AVM_PRIVATE_KEY=<base64-encoded Algorand private key>
AVM_ADDRESS=<the matching Algorand address — receives payments>
ALGOD_SERVER=https://testnet-api.algonode.cloud
ALGOD_TOKEN=
FACILITATOR_URL=https://facilitator.goplausible.xyz
```

### 4. Run the server
```bash
npx tsx server.ts
```
Server starts on `http://localhost:4022`.

### 5. Test the full payment flow
In a second terminal:
```bash
npx tsx test-client.ts
```
This signs and sends a real testnet USDC payment, confirms settlement, and
prints the on-chain transaction ID.

## Getting testnet funds

1. **Test ALGO** (for transaction fees): [Algorand TestNet Dispenser](https://bank.testnet.algorand.network)
2. **Test USDC** (asset ID `10458941`): [Circle Testnet Faucet](https://faucet.circle.com)
   (select Algorand network) — your account must first be **opted in** to
   the asset; run `node optin.js` with your key configured to do this.

## Example request/response

**Request:**
```
POST /api/optimize
Content-Type: application/json

{ "code": "int 1\nint 1\n+\nreturn" }
```

**First response (402 — payment required):**
```json
{}
```
`payment-required` header (base64) decodes to payment terms: amount, asset,
payee address, network.

**After payment is attached and settled (200):**
```json
{
  "report": {
    "issues": ["..."],
    "estimatedSavings": "..."
  },
  "input": "int 1\nint 1\n+\nreturn"
}
```
`PAYMENT-RESPONSE` header (base64) decodes to the settlement receipt,
including the on-chain transaction ID:
```json
{
  "success": true,
  "transaction": "<algorand transaction id>",
  "network": "algorand:...",
  "payer": "<payer address>"
}
```

## Deployment

https://teal-optimizer-main-five.vercel.app/

## Team

Moiz Hakim patra - AI Logic & Frontend
Naumaan Ahmed Aamer Khateeb - Blockchain & Payment Infrastructure

## Known limitations / prototype scope

- Currently on Algorand TestNet; architecture is Mainnet-ready (swap network
  constant, asset ID, and RPC endpoint).
- The "SLM" layer uses Groq with Llama 3.1 8B Instant. The model explains and prioritizes deterministic analyzer findings rather than discovering unsupported issues.
- Frontend wallet integration uses Pera Wallet on TestNet for live signing.
## Autonomous Agent / CLI

The repository also exposes the same paid endpoint to an autonomous x402 client. The agent client receives the real HTTP 402 challenge, enforces a spending policy, signs a Testnet payment, retries, and returns the transaction-linked settlement receipt.

Configure a dedicated Testnet wallet for the agent:

```
AGENT_PRIVATE_KEY=<dedicated testnet signing key>
AGENT_MAX_PAYMENT_ATOMIC=10000
AGENT_API_URL=http://localhost:4022
AGENT_DEMO_ENABLED=true
VITE_API_BASE_URL=http://localhost:4022
```

Run the CLI:

```bash
npm run agent -- analyze ../test-cases/4_inefficient_balance_check.teal
```

Machine-readable output:

```bash
npm run agent -- analyze ../test-cases/4_inefficient_balance_check.teal --json --output report.json
```

The web Agent Playground calls `/api/agent-demo`, which uses the same reusable agent client rather than simulating payment events.

## Optimization validation

When deterministic optimization produces TEAL, the backend sends the optimized source to Algod's TEAL compile endpoint for static validation. Invalid optimized TEAL is rejected and the original code is preserved. Gas/memory/program-size improvements remain estimates unless independently executed or benchmarked.
