#!/usr/bin/env node
import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { createAgentClient } from "./agent-client";

function argValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  return index >= 0 ? args[index + 1] : undefined;
}

function hasFlag(args: string[], flag: string): boolean {
  return args.includes(flag);
}

function usage(): never {
  console.log(`CodeOptimizer Agent CLI\n\nUsage:\n  codeoptimizer analyze <file> [--json] [--output report.json]\n\nEnvironment:\n  AGENT_API_URL               Optimizer API origin (default: http://localhost:4022)\n  AGENT_PRIVATE_KEY           Dedicated Algorand Testnet agent signing key\n  AGENT_MAX_PAYMENT_ATOMIC    Maximum allowed atomic USDC payment (default: 10000)\n`);
  process.exit(0);
}

function printEvent(detail: string | undefined, json: boolean) {
  if (json || !detail) return;
  console.log(`  ${detail}`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || hasFlag(args, "--help") || args[0] !== "analyze") usage();
  const file = args[1];
  if (!file) usage();

  const json = hasFlag(args, "--json");
  const output = argValue(args, "--output");
  const code = await fs.readFile(file, "utf8");

  const client = createAgentClient({
    onEvent: (event) => {
      if (json) return;
      switch (event.name) {
        case "request_sent": console.log("→ Requesting optimization report"); break;
        case "payment_required": console.log(`← ${event.detail || "402 Payment Required"}`); break;
        case "payment_policy_approved": console.log("✓ Agent payment policy approved"); break;
        case "payment_signed": console.log("✓ x402 payment signed"); break;
        case "payment_submitted": console.log("→ Payment submitted"); break;
        case "payment_verified": console.log("✓ Facilitator verified payment"); break;
        case "settlement_confirmed": console.log("✓ Algorand settlement confirmed"); break;
        case "retrying": console.log("→ Retrying paid request"); break;
        case "report_received": console.log("✓ Optimization report received"); break;
        case "error": console.error(`✕ ${event.detail}`); break;
      }
    },
  });

  if (!json) {
    console.log("\nCODEOPTIMIZER AGENT\n────────────────────────");
    console.log(`Contract: ${path.basename(file)}\n`);
  }

  const result = await client.optimize(code);
  const payload = {
    contract: path.basename(file),
    payment: result.payment,
    receipt: result.receipt,
    report: result.report,
    events: result.events,
  };

  if (output) {
    await fs.writeFile(output, JSON.stringify(payload, null, 2), "utf8");
  }

  if (json) {
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  const report = result.report as any;
  console.log("\nOPTIMIZATION SUMMARY\n────────────────────────");
  console.log(`Score: ${report.efficiency_score ?? "—"}/100`);
  const metrics = report.optimization_metrics;
  if (metrics) {
    console.log(`Gas: ${metrics.gas_efficiency.before.value} → ${metrics.gas_efficiency.after.value} (${metrics.gas_efficiency.delta_percent}% projected)`);
    console.log(`Memory/State: ${metrics.memory_state.before.value} → ${metrics.memory_state.after.value}`);
    console.log(`Program Size: ${metrics.program_size.before.value} → ${metrics.program_size.after.value} ${metrics.program_size.unit || ""}`);
  }
  if (report.teal_validation) console.log(`TEAL validation: ${report.teal_validation.status}`);
  console.log(`Transaction: ${result.receipt?.transaction || "—"}`);
  if (output) console.log(`Report saved: ${output}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
