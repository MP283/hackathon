#!/usr/bin/env node
import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import Groq from "groq-sdk";
import { createAgentClient, type AgentEvent } from "./agent-client";

export interface DeveloperAgentDecision {
  shouldOptimize: boolean;
  reason: string;
  priority: "low" | "medium" | "high";
}

export interface DeveloperAgentPostDecision {
  useOptimized: boolean;
  reason: string;
}

export interface DeveloperAgentResult {
  contract?: string;
  decision: DeveloperAgentDecision;
  postDecision?: DeveloperAgentPostDecision;
  action: "recommended" | "kept_original" | "skipped";
  selectedCode?: string;
  approvalRequired?: boolean;
  payment?: { amount: string; network: string; payTo: string };
  receipt?: any;
  report?: any;
  events: AgentEvent[];
}

const MODEL = process.env.AGENT_REASONING_MODEL || "llama-3.1-8b-instant";

function extractJson<T>(text: string): T {
  const fenced = text.match(/```json\s*([\s\S]*?)\s*```/i)?.[1];
  return JSON.parse((fenced || text).trim()) as T;
}

async function callReasoningAgent(system: string, user: string): Promise<any> {
  const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
  const response = await groq.chat.completions.create({
    model: MODEL,
    temperature: 0,
    response_format: { type: "json_object" },
    messages: [
      { role: "system", content: system },
      { role: "user", content: user },
    ],
  });
  const content = response.choices[0]?.message?.content;
  if (!content) throw new Error("Reasoning agent returned no decision.");
  return extractJson<any>(content);
}

export async function decideWhetherToOptimize(code: string): Promise<DeveloperAgentDecision> {
  if (!process.env.GROQ_API_KEY) throw new Error("Missing GROQ_API_KEY for the developer agent.");

  const decision = await callReasoningAgent(
    [
      "You are a developer agent managing an Algorand smart-contract workflow.",
      "You are deciding whether to call a paid smart-contract optimization service.",
      "The service costs exactly $0.01 USDC per request.",
      "Recommend calling it when the contract is non-trivial or contains plausible gas, state/memory, or program-size inefficiency.",
      "Do not claim to have already run static analysis or the paid service.",
      "Return JSON only: shouldOptimize (boolean), reason (string), priority (low|medium|high).",
    ].join("\n"),
    `Decide whether this generated Algorand contract is worth sending to the paid optimizer.\n\nCODE:\n${code}`,
  );

  if (typeof decision.shouldOptimize !== "boolean") throw new Error("Invalid agent decision: shouldOptimize.");
  if (typeof decision.reason !== "string") throw new Error("Invalid agent decision: reason.");
  if (!["low", "medium", "high"].includes(decision.priority)) throw new Error("Invalid agent decision: priority.");
  return decision as DeveloperAgentDecision;
}

export async function decideWhetherToAdopt(report: any): Promise<DeveloperAgentPostDecision> {
  const optimizedCode = report?.code_optimization?.optimized_code;
  const validationStatus = report?.teal_validation?.status;
  const metrics = report?.optimization_metrics;
  const gasImprovement = Number(metrics?.gas_efficiency?.delta_percent ?? 0);
  const sizeBefore = Number(metrics?.program_size?.before?.value ?? 0);
  const sizeAfter = Number(metrics?.program_size?.after?.value ?? 0);

  if (!optimizedCode || validationStatus !== "validated") {
    return {
      useOptimized: false,
      reason: "The optimizer did not return TEAL that passed deterministic validation.",
    };
  }

  const decision = await callReasoningAgent(
    [
      "You are a developer agent deciding whether to adopt an optimization returned by a paid Algorand smart-contract optimization service.",
      "Only adopt the optimized contract when deterministic TEAL validation passed and the projected improvement is meaningful.",
      "Return JSON only: useOptimized (boolean), reason (string).",
    ].join("\n"),
    JSON.stringify({
      validationStatus,
      gasImprovementPercent: gasImprovement,
      programSizeBefore: sizeBefore,
      programSizeAfter: sizeAfter,
      optimizedCodePresent: true,
      score: report?.efficiency_score,
    }),
  );

  return {
    useOptimized: Boolean(decision.useOptimized),
    reason: String(decision.reason || "No reason supplied."),
  };
}

export interface RunDeveloperAgentOptions {
  apiBaseUrl?: string;
  onEvent?: (event: AgentEvent) => void;
}

export async function runDeveloperAgent(
  code: string,
  options: RunDeveloperAgentOptions = {},
): Promise<DeveloperAgentResult> {
  if (!process.env.GROQ_API_KEY) throw new Error("Missing GROQ_API_KEY for the developer agent.");

  const localEvents: AgentEvent[] = [];
  const emit = (name: AgentEvent["name"], detail: string) => {
    const event: AgentEvent = { name, detail, timestamp: new Date().toISOString() };
    localEvents.push(event);
    options.onEvent?.(event);
  };

  const decision = await decideWhetherToOptimize(code);
  emit(
    "agent_decision",
    decision.shouldOptimize
      ? `Call paid optimizer (${decision.priority} priority)`
      : `Skip paid optimizer: ${decision.reason}`,
  );

  if (!decision.shouldOptimize) {
    return {
      decision,
      action: "skipped",
      selectedCode: code,
      events: localEvents,
    };
  }

  const client = createAgentClient({
    apiBaseUrl: options.apiBaseUrl,
    onEvent: (event) => {
      localEvents.push(event);
      options.onEvent?.(event);
    },
  });

  const paidResult = await client.optimize(code);
  const report = paidResult.report as any;
  emit("report_received", "Developer agent received optimization report");

  const postDecision = await decideWhetherToAdopt(report);
  emit(
    "adoption_decision",
    postDecision.useOptimized
      ? `Use optimized contract: ${postDecision.reason}`
      : `Keep original contract: ${postDecision.reason}`,
  );

  const selectedCode = postDecision.useOptimized
    ? report?.code_optimization?.optimized_code
    : code;

  return {
    decision,
    postDecision,
    action: postDecision.useOptimized ? "recommended" : "kept_original",
    selectedCode,
    approvalRequired: postDecision.useOptimized,
    payment: paidResult.payment,
    receipt: paidResult.receipt,
    report,
    events: localEvents,
  };
}

async function main() {
  const file = process.argv[2];
  if (!file) {
    console.error("Usage: npx --yes tsx developer-agent.ts <contract-file>");
    process.exit(2);
  }

  const code = await fs.readFile(file, "utf8");
  const name = path.basename(file);

  console.log("\nDEVELOPER AGENT\n────────────────────────────────");
  console.log(`Contract: ${name}`);
  console.log("🤖 Agent: deciding whether optimization is worth $0.01...\n");

  const result = await runDeveloperAgent(code, {
    onEvent: (event) => {
      if (event.name === "agent_decision") console.log(`🤖 ${event.detail}`);
      else if (event.name === "adoption_decision") console.log(`🤖 ${event.detail}`);
      else if (event.name === "request_sent") console.log(`→ ${event.detail}`);
      else if (event.name === "payment_required") console.log("← 402 Payment Required");
      else if (event.name === "payment_policy_approved") console.log("✓ Agent payment policy approved");
      else if (event.name === "payment_signed") console.log("✓ Agent signed x402 payment");
      else if (event.name === "payment_submitted") console.log("→ Payment submitted");
      else if (event.name === "payment_verified") console.log("✓ Facilitator verified payment");
      else if (event.name === "settlement_confirmed") console.log("✓ Algorand settlement confirmed");
      else if (event.name === "retrying") console.log("→ Retrying paid request");
      else if (event.name === "report_received") console.log(`✓ ${event.detail}`);
      else if (event.name === "error") console.error(`✕ ${event.detail}`);
    },
  });

  console.log(`\nFINAL RECOMMENDATION: ${result.action === "recommended" ? "OPTIMIZED CONTRACT READY FOR APPROVAL" : result.action === "kept_original" ? "KEEP ORIGINAL CONTRACT" : "SKIP PAID OPTIMIZATION"}`);
  console.log(`Reason: ${result.postDecision?.reason || result.decision.reason}`);
  if (result.receipt?.transaction) console.log(`Transaction: ${result.receipt.transaction}`);

  const outputPath = `${file}.agent-result.json`;
  await fs.writeFile(outputPath, JSON.stringify(result, null, 2), "utf8");
  console.log(`Result saved: ${outputPath}`);
}

if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  });
}