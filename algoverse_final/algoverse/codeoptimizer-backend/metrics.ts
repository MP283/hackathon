import type { StaticAnalysis } from "./analyzer";

export type MeasurementKind = "actual" | "estimated";

export interface MetricPoint {
  value: number;
  kind: MeasurementKind;
}

export interface BeforeAfterMetric {
  label: string;
  unit: string;
  before: MetricPoint;
  after: MetricPoint;
  delta: number;
  delta_percent: number;
  savings_kind: MeasurementKind;
  note: string;
}

export interface OptimizationMetrics {
  gas_efficiency: BeforeAfterMetric;
  memory_state: BeforeAfterMetric;
  program_size: BeforeAfterMetric;
  breakdown: {
    actual: {
      opcode_budget: number;
      state_reads: number;
      program_bytes: number;
      instructions: number;
    };
    estimated_savings: {
      opcode_budget: number;
      state_reads: number;
      program_bytes: number;
    };
  };
  footnotes: string[];
}

const DEFAULT_OPCODE_COST = 1;

const TEAL_OPCODE_COSTS: Record<string, number> = {
  balance: 11,
  min_balance: 11,
  sha256: 35,
  keccak256: 35,
  sha512_256: 35,
  sha3_256: 35,
  ed25519verify: 3300,
  ed25519verify_bare: 3300,
  ecdsa_verify: 4900,
  ecdsa_verify_bare: 4900,
  muldiv: 2,
  muldivw: 2,
  expw: 2,
  bsqrt: 2,
  bzero: 2,
  bset: 2,
  bget: 2,
  bdel: 2,
};

const PYTEAL_CONSTRUCT_COSTS: Record<string, number> = {
  "app.global_get": 2,
  "app.local_get": 2,
  "txn.field": 1,
  assert: 1,
  return: 1,
  branch: 2,
};

interface ParsedInstruction {
  lineNumber: number;
  opcode: string;
  normalized: string;
}

interface SavingsEstimate {
  opcode_budget: number;
  state_reads: number;
  program_bytes: number;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function percentChange(before: number, after: number): number {
  if (before <= 0) return 0;
  return round1(((before - after) / before) * 100);
}

function stripComments(line: string): string {
  const idx = line.indexOf("//");
  return (idx >= 0 ? line.slice(0, idx) : line).trim();
}

function parseTealInstructions(code: string): ParsedInstruction[] {
  const parsed: ParsedInstruction[] = [];

  code.split("\n").forEach((rawLine, index) => {
    const lineNumber = index + 1;
    const withoutComment = stripComments(rawLine).trim();
    if (!withoutComment) return;

    const labelSplit = withoutComment.split(":");
    const instructionPart =
      labelSplit.length > 1 && labelSplit.slice(1).join(":").trim() === ""
        ? ""
        : labelSplit.length > 1
          ? labelSplit.slice(1).join(":").trim()
          : withoutComment;

    if (!instructionPart) return;

    const tokens = instructionPart.split(/\s+/);
    const opcode = tokens[0].toLowerCase();
    parsed.push({
      lineNumber,
      opcode,
      normalized: [opcode, ...tokens.slice(1)].join(" "),
    });
  });

  return parsed;
}

function lineByteLength(code: string, lineNumber: number): number {
  const line = code.split("\n")[lineNumber - 1] ?? "";
  return Buffer.byteLength(line, "utf8");
}

function isStateReadOpcode(opcode: string): boolean {
  return (
    opcode === "global" ||
    opcode === "local" ||
    opcode === "load" ||
    opcode === "txn" ||
    opcode === "gtxn" ||
    opcode === "app_global_get" ||
    opcode === "app_local_get" ||
    opcode === "app_global_get_ex" ||
    opcode === "app_local_get_ex"
  );
}

function computeActualOpcodeBudget(code: string, analysis: StaticAnalysis): number {
  if (analysis.input_type === "teal") {
    return parseTealInstructions(code).reduce(
      (sum, line) => sum + (TEAL_OPCODE_COSTS[line.opcode] ?? DEFAULT_OPCODE_COST),
      0
    );
  }

  if (analysis.input_type === "pyteal") {
    return Object.entries(analysis.opcode_counts).reduce(
      (sum, [name, count]) => sum + (PYTEAL_CONSTRUCT_COSTS[name] ?? DEFAULT_OPCODE_COST) * count,
      0
    );
  }

  return analysis.total_opcodes;
}

function computeActualStateReads(code: string, analysis: StaticAnalysis): number {
  const globalReads = Object.values(analysis.global_get_reads).reduce((sum, count) => sum + count, 0);
  const localReads = Object.values(analysis.local_get_reads).reduce((sum, count) => sum + count, 0);

  if (analysis.input_type === "teal") {
    const txnReads =
      (analysis.opcode_counts.txn ?? 0) +
      (analysis.opcode_counts.gtxn ?? 0) +
      (analysis.opcode_counts.load ?? 0);
    return globalReads + localReads + txnReads;
  }

  const txnReads = analysis.opcode_counts["txn.field"] ?? 0;
  return globalReads + localReads + txnReads;
}

function estimateRedundantGlobalSavings(analysis: StaticAnalysis): SavingsEstimate {
  let opcodeBudget = 0;
  let stateReads = 0;

  for (const count of Object.values(analysis.global_get_reads)) {
    if (count <= 1) continue;
    const redundant = count - 1;
    opcodeBudget += redundant;
    stateReads += redundant;
  }

  return { opcode_budget: opcodeBudget, state_reads: stateReads, program_bytes: 0 };
}

function estimateRedundantLocalSavings(analysis: StaticAnalysis): SavingsEstimate {
  let opcodeBudget = 0;
  let stateReads = 0;

  for (const count of Object.values(analysis.local_get_reads)) {
    if (count <= 1) continue;
    const redundant = count - 1;
    opcodeBudget += redundant;
    stateReads += redundant;
  }

  return { opcode_budget: opcodeBudget, state_reads: stateReads, program_bytes: 0 };
}

function estimateStackPatternSavings(code: string, analysis: StaticAnalysis): SavingsEstimate {
  if (analysis.input_type !== "teal") {
    return { opcode_budget: 0, state_reads: 0, program_bytes: 0 };
  }

  const patterns = [
    { opcodes: ["dup", "pop"], size: 2 },
    { opcodes: ["swap", "swap"], size: 2 },
    { opcodes: ["dup", "dup", "pop", "pop"], size: 4 },
  ];

  const instructions = parseTealInstructions(code);
  const opcodes = instructions.map((line) => line.opcode);
  let opcodeBudget = 0;
  let programBytes = 0;

  for (const pattern of patterns) {
    for (let i = 0; i <= opcodes.length - pattern.size; i += 1) {
      const slice = opcodes.slice(i, i + pattern.size);
      if (slice.join("|") !== pattern.opcodes.join("|")) continue;
      opcodeBudget += pattern.size;
      for (let j = 0; j < pattern.size; j += 1) {
        programBytes += lineByteLength(code, instructions[i + j].lineNumber);
      }
    }
  }

  return { opcode_budget: opcodeBudget, state_reads: 0, program_bytes: programBytes };
}

function estimateConstantFoldingSavings(code: string, analysis: StaticAnalysis): SavingsEstimate {
  if (analysis.input_type === "teal") {
    const instructions = parseTealInstructions(code);
    let opcodeBudget = 0;
    let programBytes = 0;

    for (let i = 0; i < instructions.length - 2; i += 1) {
      const a = instructions[i];
      const b = instructions[i + 1];
      const c = instructions[i + 2];
      if (a.opcode !== "int" || b.opcode !== "int") continue;
      if (!["+", "-", "*", "/", "%", "==", "!=", "<", ">", "<=", ">="].includes(c.opcode)) continue;

      opcodeBudget += 2;
      programBytes +=
        lineByteLength(code, a.lineNumber) +
        lineByteLength(code, b.lineNumber) +
        lineByteLength(code, c.lineNumber);
    }

    return { opcode_budget: opcodeBudget, state_reads: 0, program_bytes: programBytes };
  }

  const foldIssues = analysis.issues.filter((issue) => issue.category === "constant_folding");
  return {
    opcode_budget: foldIssues.length * 2,
    state_reads: 0,
    program_bytes: foldIssues.length * 18,
  };
}

function estimateDuplicateSequenceSavings(code: string, analysis: StaticAnalysis): SavingsEstimate {
  if (analysis.input_type !== "teal") {
    const duplicateIssues = analysis.issues.filter(
      (issue) => issue.category === "duplicate_computation"
    );
    return {
      opcode_budget: duplicateIssues.length * 3,
      state_reads: duplicateIssues.length,
      program_bytes: duplicateIssues.length * 24,
    };
  }

  const instructions = parseTealInstructions(code);
  const savings: SavingsEstimate = { opcode_budget: 0, state_reads: 0, program_bytes: 0 };
  const consumedLines = new Set<number>();

  for (let windowSize = 4; windowSize >= 2; windowSize -= 1) {
    const positions = new Map<string, number[]>();

    for (let i = 0; i <= instructions.length - windowSize; i += 1) {
      const chunk = instructions.slice(i, i + windowSize);
      if (chunk.some((line) => ["bnz", "bz", "return", "err"].includes(line.opcode))) continue;

      const key = chunk.map((line) => line.normalized).join("||");
      const starts = positions.get(key) ?? [];
      starts.push(i);
      positions.set(key, starts);
    }

    for (const [key, starts] of positions.entries()) {
      if (starts.length < 2) continue;

      for (let duplicateIndex = 1; duplicateIndex < starts.length; duplicateIndex += 1) {
        const start = starts[duplicateIndex];
        const chunk = instructions.slice(start, start + windowSize);
        const lineNumbers = chunk.map((line) => line.lineNumber);
        if (lineNumbers.some((lineNumber) => consumedLines.has(lineNumber))) continue;

        savings.opcode_budget += windowSize;
        savings.state_reads += chunk.filter((line) => isStateReadOpcode(line.opcode)).length;
        savings.program_bytes += lineNumbers.reduce(
          (sum, lineNumber) => sum + lineByteLength(code, lineNumber),
          0
        );

        lineNumbers.forEach((lineNumber) => consumedLines.add(lineNumber));
        if (starts.length > 2) break;
      }
    }
  }

  return savings;
}

function estimateBranchSavings(analysis: StaticAnalysis): SavingsEstimate {
  const branchIssues = analysis.issues.filter((issue) => issue.category === "unnecessary_branch");
  return {
    opcode_budget: branchIssues.length,
    state_reads: 0,
    program_bytes: branchIssues.length * 10,
  };
}

function mergeSavings(parts: SavingsEstimate[]): SavingsEstimate {
  return parts.reduce(
    (total, part) => ({
      opcode_budget: total.opcode_budget + part.opcode_budget,
      state_reads: total.state_reads + part.state_reads,
      program_bytes: total.program_bytes + part.program_bytes,
    }),
    { opcode_budget: 0, state_reads: 0, program_bytes: 0 }
  );
}

function estimateTotalSavings(code: string, analysis: StaticAnalysis): SavingsEstimate {
  return mergeSavings([
    estimateRedundantGlobalSavings(analysis),
    estimateRedundantLocalSavings(analysis),
    estimateStackPatternSavings(code, analysis),
    estimateConstantFoldingSavings(code, analysis),
    estimateDuplicateSequenceSavings(code, analysis),
    estimateBranchSavings(analysis),
  ]);
}

function buildMetric(
  label: string,
  unit: string,
  beforeValue: number,
  savings: number,
  note: string
): BeforeAfterMetric {
  const safeBefore = Math.max(0, Math.round(beforeValue));
  const safeSavings = Math.max(0, Math.round(savings));
  const afterValue = Math.max(0, safeBefore - safeSavings);

  return {
    label,
    unit,
    before: { value: safeBefore, kind: "actual" },
    after: { value: afterValue, kind: "estimated" },
    delta: safeBefore - afterValue,
    delta_percent: percentChange(safeBefore, afterValue),
    savings_kind: "estimated",
    note,
  };
}

export function computeOptimizationMetrics(
  code: string,
  analysis: StaticAnalysis
): OptimizationMetrics {
  const actualOpcodeBudget = computeActualOpcodeBudget(code, analysis);
  const actualStateReads = computeActualStateReads(code, analysis);
  const actualProgramBytes = analysis.program_size.bytes;

  const savings = estimateTotalSavings(code, analysis);

  const opcodeByteFallback =
    savings.program_bytes > 0
      ? savings.program_bytes
      : Math.round(savings.opcode_budget * 9.5);

  return {
    gas_efficiency: buildMetric(
      "Gas Efficiency",
      "opcode budget",
      actualOpcodeBudget,
      savings.opcode_budget,
      "Before is summed TEAL opcode costs. After applies estimated opcode removals from static findings."
    ),
    memory_state: buildMetric(
      "Memory / State",
      "reads",
      actualStateReads,
      savings.state_reads,
      "Before counts txn/global/local/scratch reads. After removes estimated redundant state accesses."
    ),
    program_size: buildMetric(
      "Program Size",
      "B",
      actualProgramBytes,
      Math.min(actualProgramBytes, opcodeByteFallback),
      "Before is the actual submitted source size. After subtracts estimated bytes from removable instructions."
    ),
    breakdown: {
      actual: {
        opcode_budget: actualOpcodeBudget,
        state_reads: actualStateReads,
        program_bytes: actualProgramBytes,
        instructions: analysis.program_size.instructions,
      },
      estimated_savings: {
        opcode_budget: Math.round(savings.opcode_budget),
        state_reads: Math.round(savings.state_reads),
        program_bytes: Math.round(Math.min(actualProgramBytes, opcodeByteFallback)),
      },
    },
    footnotes: [
      "Before values are deterministic measurements from the submitted code.",
      "After values and percentage improvements are estimated projections, not compiled or executed results.",
      "Gas efficiency uses TEAL opcode cost weights (e.g. balance = 11, most ops = 1).",
    ],
  };
}

export function formatMetricLine(metric: BeforeAfterMetric): string {
  const before = `${metric.before.value}${metric.unit === "B" ? " B" : ""}`;
  const after = `${metric.after.value}${metric.unit === "B" ? " B" : ""}`;
  const arrow = metric.delta > 0 ? `↓ ${metric.delta_percent}%` : "no change";
  return `${metric.label}\nBefore:  ${before}\nAfter:   ${after}\n         ${arrow}`;
}
