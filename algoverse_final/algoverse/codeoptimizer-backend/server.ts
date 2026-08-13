import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { paymentMiddleware, x402ResourceServer } from "@x402-avm/hono";
import { registerExactAvmScheme } from "@x402-avm/avm/exact/server";
import { HTTPFacilitatorClient } from "@x402-avm/core/server";
import Groq from "groq-sdk";
import "dotenv/config";
import { cors } from "hono/cors";
import { buildFinalReport } from "./reportPipeline";
import { createAgentClient } from "./agent-client";
import { runDeveloperAgent } from "./developer-agent";

const port = Number(process.env.PORT) || 4022;
const app = new Hono();
const agentDemoState = { windowStartedAt: Date.now(), runs: 0, atomicSpent: 0n };
app.use(
  "/*",
  cors({
    origin: ["http://localhost:5173", "https://teal-optimizer-main-five.vercel.app"],
    allowHeaders: [
      "Content-Type",
      "PAYMENT-SIGNATURE",
      "X-PAYMENT",
      "Access-Control-Expose-Headers",
    ],
    exposeHeaders: ["PAYMENT-RESPONSE", "X-PAYMENT-RESPONSE", "payment-required"],
    allowMethods: ["GET", "POST", "OPTIONS"],
  })
);
const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });

const facilitatorClient = new HTTPFacilitatorClient({
  url: "https://facilitator.goplausible.xyz",
});
const server = new x402ResourceServer(facilitatorClient);
registerExactAvmScheme(server);

const TESTNET_NETWORK = "algorand:SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI=";

const routes = {
  "POST /api/optimize": {
    accepts: {
      scheme: "exact",
      network: TESTNET_NETWORK,
      payTo: process.env.AVM_ADDRESS!,
      price: "$0.01",
    },
    description: "Code optimization report",
  },
};

app.use(paymentMiddleware(routes, server));

app.post("/api/optimize", async (c) => {
  const body = await c.req.json();
  const code = body.code;

  if (!code || typeof code !== "string" || code.trim().length === 0) {
    return c.json({ error: "No code provided." }, 400);
  }

  try {
    const report = await buildFinalReport(groq, code);
    return c.json(report);
  } catch (err) {
    console.error("Report pipeline error:", err);
    return c.json({ error: "Failed to analyze code. Please try again." }, 500);
  }
});

app.post("/api/agent-demo", async (c) => {
  if (process.env.AGENT_DEMO_ENABLED !== "true") {
    return c.json({ error: "Agent demo is disabled." }, 404);
  }

  const body = await c.req.json().catch(() => ({}));
  const code = body.code;
  if (!code || typeof code !== "string" || code.trim().length === 0) {
    return c.json({ error: "No code provided." }, 400);
  }

  const now = Date.now();
  const windowMs = 60_000;
  const maxRuns = Number(process.env.AGENT_DEMO_MAX_RUNS_PER_MINUTE) || 3;
  const maxSessionAtomic = BigInt(process.env.AGENT_DEMO_MAX_SESSION_ATOMIC || "50000");
  if (now - agentDemoState.windowStartedAt > windowMs) {
    agentDemoState.windowStartedAt = now;
    agentDemoState.runs = 0;
  }
  if (agentDemoState.runs >= maxRuns) {
    return c.json({ error: "Agent demo rate limit reached. Try again shortly." }, 429);
  }

  const perRequestAtomic = BigInt(process.env.AGENT_MAX_PAYMENT_ATOMIC || "10000");
  if (agentDemoState.atomicSpent + perRequestAtomic > maxSessionAtomic) {
    return c.json({ error: "Agent demo session spending cap reached." }, 429);
  }

  try {
    const result = await runDeveloperAgent(code, {
      apiBaseUrl: process.env.AGENT_API_URL || `http://localhost:${port}`,
    });
    agentDemoState.runs += 1;
    if (result.payment) agentDemoState.atomicSpent += perRequestAtomic;
    return c.json(result);
  } catch (err) {
    console.error("Developer agent demo error:", err);
    return c.json({ error: err instanceof Error ? err.message : "Developer agent failed." }, 500);
  }
});

console.log(`Server running on port ${port}`);
serve({ fetch: app.fetch, port });