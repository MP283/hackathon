import { analyzeCode } from "./analyzer";
import { optimizeCode, buildSideBySidePreview } from "./optimizer";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const samples: Array<{ label: string; code: string }> = [
  {
    label: "4_inefficient_balance_check.teal",
    code: readFileSync(resolve(__dirname, "../test-cases/4_inefficient_balance_check.teal"), "utf8"),
  },
  {
    label: "5_inefficient_counter_app.py",
    code: readFileSync(resolve(__dirname, "../test-cases/5_inefficient_counter_app.py"), "utf8"),
  },
  {
    label: "dup-pop-sample",
    code: `#pragma version 8
txn Amount
dup
pop
int 1000
>=
return`,
  },
];

for (const sample of samples) {
  const code = sample.code;
  const analysis = analyzeCode(code);
  const optimization = optimizeCode(code, analysis);
  const label = sample.label;

  console.log(`\n=== ${label} ===`);
  console.log(`has_changes: ${optimization.has_changes}`);
  console.log(`proposals: ${optimization.proposals.length}`);
  optimization.proposals.forEach((proposal) => {
    console.log(`- ${proposal.optimization}: ${proposal.estimated_improvement}`);
  });
  console.log(buildSideBySidePreview(optimization.original_code, optimization.optimized_code));
  console.log("\n--- OPTIMIZED CODE ---\n");
  console.log(optimization.optimized_code);
}
