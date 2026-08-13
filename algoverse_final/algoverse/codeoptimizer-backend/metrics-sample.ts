import { analyzeCode } from "./analyzer";
import { computeOptimizationMetrics, formatMetricLine } from "./metrics";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const samples = [
  resolve(__dirname, "../test-cases/4_inefficient_balance_check.teal"),
  resolve(__dirname, "../test-cases/5_inefficient_counter_app.py"),
];

for (const sample of samples) {
  const code = readFileSync(sample, "utf8");
  const analysis = analyzeCode(code);
  const metrics = computeOptimizationMetrics(code, analysis);

  console.log(`\n=== ${sample.split(/[/\\]/).pop()} ===`);
  console.log(formatMetricLine(metrics.gas_efficiency));
  console.log(formatMetricLine(metrics.memory_state));
  console.log(formatMetricLine(metrics.program_size));
  console.log(JSON.stringify(metrics, null, 2));
}
