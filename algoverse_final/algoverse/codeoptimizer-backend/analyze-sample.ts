import { analyzeCode } from "./analyzer";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const samples = [
  resolve(__dirname, "../test-cases/4_inefficient_balance_check.teal"),
  resolve(__dirname, "../test-cases/5_inefficient_counter_app.py"),
];

for (const sample of samples) {
  const code = readFileSync(sample, "utf8");
  const analysis = analyzeCode(code);
  console.log(`\n=== ${sample.split(/[/\\]/).pop()} ===`);
  console.log(JSON.stringify(analysis, null, 2));
}
