import { analyzeCode } from "./analyzer";
import { computeOptimizationMetrics } from "./metrics";
import { optimizeCode } from "./optimizer";
import { mergeDeterministicWithSlm } from "./reportPipeline";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const code = readFileSync(
  resolve(__dirname, "../test-cases/4_inefficient_balance_check.teal"),
  "utf8"
);

const analysis = analyzeCode(code);
const metrics = computeOptimizationMetrics(code, analysis);
const optimization = optimizeCode(code, analysis);

const staticOnly = mergeDeterministicWithSlm(analysis, optimization, null);
console.log("Static-only enriched issues:", staticOnly.length);
console.log(JSON.stringify(staticOnly[0], null, 2));

const fakeSlm = mergeDeterministicWithSlm(analysis, optimization, {
  overall_summary: "The contract repeats state reads and stack work that can be cached or removed.",
  efficiency_score: 42,
  estimated_total_savings: "~14 opcode budget saved",
  finding_explanations: [
    {
      finding_id: staticOnly[0]?.finding_id ?? "repeated_global_get-1",
      explanation: "The same global value is fetched multiple times within one execution path.",
      severity: "medium",
      priority: 1,
      optimization_suggestion: "Cache the first global read in scratch slot 0 and reuse load 0.",
      optimized_snippet: "global CurrentApplicationAddress\nstore 0\n...\nload 0",
      reasoning: "Supported by repeated global read counts in the deterministic analyzer.",
      confidence: "high",
      estimated_impact: "1 fewer global read",
    },
  ],
});

console.log("\nSLM-enriched first issue:");
console.log(JSON.stringify(fakeSlm[0], null, 2));

console.log("\nMetrics + optimization attached:");
console.log({
  gas: `${metrics.gas_efficiency.before.value} -> ${metrics.gas_efficiency.after.value}`,
  proposals: optimization.proposals.length,
});
