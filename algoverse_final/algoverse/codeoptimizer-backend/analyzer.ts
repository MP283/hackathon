export type IssueCategory =
  | "repeated_global_get"
  | "repeated_local_get"
  | "redundant_stack"
  | "duplicate_computation"
  | "unnecessary_branch"
  | "constant_folding";

export type IssueSeverity = "low" | "medium" | "high";

export interface AnalysisIssue {
  id: string;
  category: IssueCategory;
  severity: IssueSeverity;
  title: string;
  description: string;
  line_reference: string;
  lines: number[];
  suggested_fix: string;
  estimated_savings: string;
}

export interface ProgramSize {
  lines: number;
  instructions: number;
  bytes: number;
}

export interface StaticAnalysis {
  input_type: "teal" | "pyteal" | "unknown";
  program_size: ProgramSize;
  opcode_counts: Record<string, number>;
  global_get_reads: Record<string, number>;
  local_get_reads: Record<string, number>;
  total_opcodes: number;
  issues: AnalysisIssue[];
  efficiency_score: number;
}

interface ParsedLine {
  lineNumber: number;
  raw: string;
  opcode: string;
  args: string[];
  normalized: string;
}

const CONSTANT_OPS = new Set(["+", "-", "*", "/", "%", "==", "!=", "<", ">", "<=", ">="]);

const STACK_REDUNDANT_PATTERNS: Array<{
  pattern: string[];
  title: string;
  fix: string;
  severity: IssueSeverity;
  savings: string;
}> = [
  {
    pattern: ["dup", "pop"],
    title: "Redundant dup/pop pair",
    fix: "Remove the dup/pop pair; it pushes and immediately discards a value.",
    severity: "medium",
    savings: "~2 opcode budget saved",
  },
  {
    pattern: ["swap", "swap"],
    title: "Canceling swap pair",
    fix: "Remove both swap instructions; they cancel each other out.",
    severity: "low",
    savings: "~2 opcode budget saved",
  },
  {
    pattern: ["dup", "dup", "pop", "pop"],
    title: "Redundant double dup/pop",
    fix: "Use a single dup if you need one extra stack copy, or remove all four ops.",
    severity: "medium",
    savings: "~4 opcode budget saved",
  },
];

function detectInputType(code: string): StaticAnalysis["input_type"] {
  const trimmed = code.trim();
  if (/^#pragma\s+version/m.test(trimmed)) return "teal";
  if (
    /\b(from pyteal import|import pyteal|App\.globalGet|App\.localGet|Txn\.|Global\.|If\s*\()/m.test(
      trimmed
    )
  ) {
    return "pyteal";
  }
  if (/^\s*(int|byte|txn|global|local|load|store|app_|gtxn|return|err)\b/m.test(trimmed)) {
    return "teal";
  }
  return "unknown";
}

function stripComments(line: string): string {
  let result = "";
  let inString = false;
  let quote = "";

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    const next = line[i + 1];

    if (!inString && ch === "/" && next === "/") break;
    if (!inString && (ch === '"' || ch === "'")) {
      inString = true;
      quote = ch;
      result += ch;
      continue;
    }
    if (inString && ch === quote && line[i - 1] !== "\\") {
      inString = false;
      quote = "";
      result += ch;
      continue;
    }

    result += ch;
  }

  return result.trim();
}

function parseTealLines(code: string): ParsedLine[] {
  const parsed: ParsedLine[] = [];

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
    const args = tokens.slice(1);
    const normalized = [opcode, ...args].join(" ");

    parsed.push({
      lineNumber,
      raw: rawLine,
      opcode,
      args,
      normalized,
    });
  });

  return parsed;
}

function formatLineReference(lines: number[]): string {
  if (lines.length === 0) return "N/A";
  if (lines.length === 1) return `line ${lines[0]}`;
  const sorted = [...lines].sort((a, b) => a - b);
  const contiguous =
    sorted[sorted.length - 1] - sorted[0] === sorted.length - 1 &&
    sorted.length > 1;
  if (contiguous) return `lines ${sorted[0]}-${sorted[sorted.length - 1]}`;
  return `lines ${sorted.join(", ")}`;
}

function evaluateConstantOp(op: string, left: bigint, right: bigint): bigint | null {
  switch (op) {
    case "+":
      return left + right;
    case "-":
      return left - right;
    case "*":
      return left * right;
    case "/":
      return right === 0n ? null : left / right;
    case "%":
      return right === 0n ? null : left % right;
    case "==":
      return left === right ? 1n : 0n;
    case "!=":
      return left !== right ? 1n : 0n;
    case "<":
      return left < right ? 1n : 0n;
    case ">":
      return left > right ? 1n : 0n;
    case "<=":
      return left <= right ? 1n : 0n;
    case ">=":
      return left >= right ? 1n : 0n;
    default:
      return null;
  }
}

function parseIntLiteral(token: string): bigint | null {
  const lower = token.toLowerCase();
  if (lower.startsWith("0x")) {
    try {
      return BigInt(lower);
    } catch {
      return null;
    }
  }
  if (/^-?\d+$/.test(lower)) {
    try {
      return BigInt(lower);
    } catch {
      return null;
    }
  }
  return null;
}

function countTealOpcodes(lines: ParsedLine[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const line of lines) {
    counts[line.opcode] = (counts[line.opcode] ?? 0) + 1;
  }
  return counts;
}

function extractTealGlobalReads(lines: ParsedLine[]): Record<string, number> {
  const reads: Record<string, number> = {};

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.opcode === "global" && line.args.length > 0) {
      const key = line.args.join(" ");
      reads[key] = (reads[key] ?? 0) + 1;
    } else if (line.opcode === "app_global_get" && i > 0) {
      const prev = lines[i - 1];
      if (prev.opcode === "byte" && prev.args.length > 0) {
        const key = prev.args.join(" ").replace(/^"|"$/g, "");
        reads[key] = (reads[key] ?? 0) + 1;
      }
    }
  }

  return reads;
}

function extractTealLocalReads(lines: ParsedLine[]): Record<string, number> {
  const reads: Record<string, number> = {};

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.opcode === "local" && line.args.length > 0) {
      const key = line.args.join(" ");
      reads[key] = (reads[key] ?? 0) + 1;
    } else if (line.opcode === "app_local_get" && i > 0) {
      const prev = lines[i - 1];
      if (prev.opcode === "byte" && prev.args.length > 0) {
        const key = prev.args.join(" ").replace(/^"|"$/g, "");
        reads[key] = (reads[key] ?? 0) + 1;
      }
    } else if (line.opcode === "load" && line.args.length > 0) {
      const slot = `scratch:${line.args[0]}`;
      reads[slot] = (reads[slot] ?? 0) + 1;
    }
  }

  return reads;
}

function analyzeRepeatedReads(
  reads: Record<string, number>,
  category: "repeated_global_get" | "repeated_local_get",
  linesByKey: Record<string, number[]>
): AnalysisIssue[] {
  const issues: AnalysisIssue[] = [];
  let issueCounter = 0;

  for (const [key, count] of Object.entries(reads)) {
    if (count <= 1) continue;
    issueCounter += 1;
    const affectedLines = linesByKey[key] ?? [];
    const isGlobal = category === "repeated_global_get";
    issues.push({
      id: `${category}-${issueCounter}`,
      category,
      severity: count >= 3 ? "high" : "medium",
      title: isGlobal
        ? `Repeated global read: ${key}`
        : `Repeated local/scratch read: ${key}`,
      description: isGlobal
        ? `Global state key "${key}" is read ${count} times. Cache it in a scratch variable after the first read.`
        : `Local/scratch slot "${key}" is loaded ${count} times without obvious reuse benefit.`,
      line_reference: formatLineReference(affectedLines),
      lines: affectedLines,
      suggested_fix: isGlobal
        ? `Store the first global "${key}" read in a scratch var and reuse it.`
        : `Reuse a cached scratch/local value instead of reloading "${key}".`,
      estimated_savings: `~${(count - 1) * 4} opcode budget saved`,
    });
  }

  return issues;
}

function collectTealReadLines(
  lines: ParsedLine[],
  kind: "global" | "local"
): Record<string, number[]> {
  const map: Record<string, number[]> = {};

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (kind === "global") {
      if (line.opcode === "global" && line.args.length > 0) {
        const key = line.args.join(" ");
        map[key] = [...(map[key] ?? []), line.lineNumber];
      } else if (line.opcode === "app_global_get" && i > 0 && lines[i - 1].opcode === "byte") {
        const key = lines[i - 1].args.join(" ").replace(/^"|"$/g, "");
        map[key] = [...(map[key] ?? []), lines[i - 1].lineNumber, line.lineNumber];
      }
    } else {
      if (line.opcode === "local" && line.args.length > 0) {
        const key = line.args.join(" ");
        map[key] = [...(map[key] ?? []), line.lineNumber];
      } else if (line.opcode === "app_local_get" && i > 0 && lines[i - 1].opcode === "byte") {
        const key = lines[i - 1].args.join(" ").replace(/^"|"$/g, "");
        map[key] = [...(map[key] ?? []), lines[i - 1].lineNumber, line.lineNumber];
      } else if (line.opcode === "load" && line.args.length > 0) {
        const key = `scratch:${line.args[0]}`;
        map[key] = [...(map[key] ?? []), line.lineNumber];
      }
    }
  }

  return map;
}

function analyzeRedundantStackOps(lines: ParsedLine[]): AnalysisIssue[] {
  const issues: AnalysisIssue[] = [];
  const opcodes = lines.map((line) => line.opcode);
  let issueCounter = 0;

  for (const candidate of STACK_REDUNDANT_PATTERNS) {
    for (let i = 0; i <= opcodes.length - candidate.pattern.length; i += 1) {
      const slice = opcodes.slice(i, i + candidate.pattern.length);
      if (slice.join("|") !== candidate.pattern.join("|")) continue;
      issueCounter += 1;
      const affected = lines.slice(i, i + candidate.pattern.length).map((line) => line.lineNumber);
      issues.push({
        id: `redundant_stack-${issueCounter}`,
        category: "redundant_stack",
        severity: candidate.severity,
        title: candidate.title,
        description: `Detected ${candidate.pattern.join(" → ")} at ${formatLineReference(affected)}.`,
        line_reference: formatLineReference(affected),
        lines: affected,
        suggested_fix: candidate.fix,
        estimated_savings: candidate.savings,
      });
    }
  }

  return issues;
}

function analyzeDuplicateComputations(lines: ParsedLine[]): AnalysisIssue[] {
  const issues: AnalysisIssue[] = [];
  const seen = new Map<string, number[]>();
  let issueCounter = 0;

  for (let windowSize = 2; windowSize <= 4; windowSize += 1) {
    for (let i = 0; i <= lines.length - windowSize; i += 1) {
      const chunk = lines.slice(i, i + windowSize);
      if (chunk.some((line) => ["label", "return", "err", "bnz", "bz"].includes(line.opcode))) {
        continue;
      }

      const key = chunk.map((line) => line.normalized).join("||");
      const startLine = chunk[0].lineNumber;
      const positions = seen.get(key) ?? [];
      positions.push(startLine);
      seen.set(key, positions);
    }
  }

  for (const [sequence, positions] of seen.entries()) {
    if (positions.length < 2) continue;
    issueCounter += 1;
    const preview = sequence.split("||").join(" → ");
    issues.push({
      id: `duplicate_computation-${issueCounter}`,
      category: "duplicate_computation",
      severity: positions.length >= 3 ? "high" : "medium",
      title: "Duplicate instruction sequence",
      description: `The sequence "${preview}" appears ${positions.length} times.`,
      line_reference: formatLineReference(positions),
      lines: positions,
      suggested_fix: "Compute the result once, store it in a scratch variable, and reuse it.",
      estimated_savings: `~${(positions.length - 1) * sequence.split("||").length * 2} opcode budget saved`,
    });
  }

  return issues;
}

function analyzeConstantFolding(lines: ParsedLine[]): AnalysisIssue[] {
  const issues: AnalysisIssue[] = [];
  let issueCounter = 0;

  for (let i = 0; i < lines.length - 2; i += 1) {
    const a = lines[i];
    const b = lines[i + 1];
    const c = lines[i + 2];
    if (a.opcode !== "int" || b.opcode !== "int" || !CONSTANT_OPS.has(c.opcode)) continue;

    const left = parseIntLiteral(a.args[0] ?? "");
    const right = parseIntLiteral(b.args[0] ?? "");
    if (left === null || right === null) continue;

    const folded = evaluateConstantOp(c.opcode, left, right);
    if (folded === null) continue;

    issueCounter += 1;
    issues.push({
      id: `constant_folding-${issueCounter}`,
      category: "constant_folding",
      severity: "low",
      title: "Constant expression can be folded",
      description: `${a.normalized}, ${b.normalized}, ${c.opcode} always evaluates to ${folded}.`,
      line_reference: formatLineReference([a.lineNumber, b.lineNumber, c.lineNumber]),
      lines: [a.lineNumber, b.lineNumber, c.lineNumber],
      suggested_fix: `Replace the three instructions with int ${folded}.`,
      estimated_savings: "~2 opcode budget saved",
    });
  }

  return issues;
}

function analyzeUnnecessaryBranches(code: string, lines: ParsedLine[]): AnalysisIssue[] {
  const issues: AnalysisIssue[] = [];
  const rawLines = code.split("\n");
  let issueCounter = 0;

  const terminators = new Set(["return", "err", "b", "jump"]);
  for (let i = 0; i < lines.length - 1; i += 1) {
    const line = lines[i];
    if (!terminators.has(line.opcode)) continue;

    const next = lines[i + 1];
    if (next.opcode.endsWith(":")) continue;
    if (/^\s*\w+\s*:/.test(rawLines[next.lineNumber - 1])) continue;

    issueCounter += 1;
    issues.push({
      id: `unnecessary_branch-${issueCounter}`,
      category: "unnecessary_branch",
      severity: "medium",
      title: "Unreachable code after terminator",
      description: `Instruction at line ${next.lineNumber} appears after ${line.opcode} and may be dead code.`,
      line_reference: formatLineReference([next.lineNumber]),
      lines: [next.lineNumber],
      suggested_fix: "Remove unreachable instructions or restructure control flow.",
      estimated_savings: "~1+ opcode budget saved",
    });
  }

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!["bnz", "bz"].includes(line.opcode) || line.args.length === 0) continue;
    const target = line.args[0].replace(":", "");
    const next = lines[i + 1];
    if (next && next.opcode === "err") {
      issueCounter += 1;
      issues.push({
        id: `unnecessary_branch-${issueCounter}`,
        category: "unnecessary_branch",
        severity: "low",
        title: "Branch with immediate err fallback",
        description: `${line.opcode} ${target} followed by err may be expressible with fewer branches.`,
        line_reference: formatLineReference([line.lineNumber, next.lineNumber]),
        lines: [line.lineNumber, next.lineNumber],
        suggested_fix: "Consider using assert or a single conditional block instead.",
        estimated_savings: "~1 opcode budget saved",
      });
    }
  }

  return issues;
}

function analyzeTeal(code: string): StaticAnalysis {
  const parsed = parseTealLines(code);
  const opcodeCounts = countTealOpcodes(parsed);
  const globalReads = extractTealGlobalReads(parsed);
  const localReads = extractTealLocalReads(parsed);
  const totalOpcodes = parsed.length;

  const issues: AnalysisIssue[] = [
    ...analyzeRepeatedReads(
      globalReads,
      "repeated_global_get",
      collectTealReadLines(parsed, "global")
    ),
    ...analyzeRepeatedReads(
      localReads,
      "repeated_local_get",
      collectTealReadLines(parsed, "local")
    ),
    ...analyzeRedundantStackOps(parsed),
    ...analyzeDuplicateComputations(parsed),
    ...analyzeConstantFolding(parsed),
    ...analyzeUnnecessaryBranches(code, parsed),
  ];

  const nonEmptyLines = code.split("\n").filter((line) => stripComments(line).trim().length > 0);

  return {
    input_type: "teal",
    program_size: {
      lines: nonEmptyLines.length,
      instructions: parsed.length,
      bytes: Buffer.byteLength(code, "utf8"),
    },
    opcode_counts: opcodeCounts,
    global_get_reads: globalReads,
    local_get_reads: localReads,
    total_opcodes: totalOpcodes,
    issues,
    efficiency_score: scoreFromIssues(issues, totalOpcodes),
  };
}

function extractPyTealExpressionReads(
  code: string,
  pattern: RegExp
): { counts: Record<string, number>; linesByKey: Record<string, number[]> } {
  const counts: Record<string, number> = {};
  const linesByKey: Record<string, number[]> = {};
  const lines = code.split("\n");

  lines.forEach((line, index) => {
    const lineNumber = index + 1;
    const cleaned = stripComments(line);
    const matches = cleaned.matchAll(pattern);
    for (const match of matches) {
      const key = (match[1] ?? "unknown").trim();
      counts[key] = (counts[key] ?? 0) + 1;
      linesByKey[key] = [...(linesByKey[key] ?? []), lineNumber];
    }
  });

  return { counts, linesByKey };
}

function analyzePyTealDuplicateComputations(code: string): AnalysisIssue[] {
  const issues: AnalysisIssue[] = [];
  const normalizedLines = code
    .split("\n")
    .map((line, index) => ({
      lineNumber: index + 1,
      text: stripComments(line).replace(/\s+/g, " ").trim(),
    }))
    .filter((line) => line.text.length > 0);

  const seen = new Map<string, number[]>();
  for (const line of normalizedLines) {
    if (line.text.length < 12) continue;
    if (!/(App\.|Txn\.|Global\.|Int\(|Bytes\(|Assert|Return)/.test(line.text)) continue;
    if (/^Return\(Int\([01]\)\),?$/.test(line.text)) continue;
    const positions = seen.get(line.text) ?? [];
    positions.push(line.lineNumber);
    seen.set(line.text, positions);
  }

  let issueCounter = 0;
  for (const [text, positions] of seen.entries()) {
    if (positions.length < 2) continue;
    issueCounter += 1;
    issues.push({
      id: `duplicate_computation-${issueCounter}`,
      category: "duplicate_computation",
      severity: "medium",
      title: "Duplicate PyTeal expression",
      description: `The expression "${text.slice(0, 80)}${text.length > 80 ? "..." : ""}" appears ${positions.length} times.`,
      line_reference: formatLineReference(positions),
      lines: positions,
      suggested_fix: "Bind the repeated expression to a ScratchVar or local variable once.",
      estimated_savings: `~${(positions.length - 1) * 5} opcode budget saved`,
    });
  }

  return issues;
}

function analyzePyTealConstantFolding(code: string): AnalysisIssue[] {
  const issues: AnalysisIssue[] = [];
  const lines = code.split("\n");
  const pattern =
    /Int\(\s*(-?\d+)\s*\)\s*([+\-*/%]|==|!=|<=|>=|<|>)\s*Int\(\s*(-?\d+)\s*\)/g;
  let issueCounter = 0;

  lines.forEach((line, index) => {
    const cleaned = stripComments(line);
    if (!cleaned || cleaned.startsWith('"""') || cleaned.startsWith("'''")) return;
    if (/^\s*#/.test(line)) return;

    for (const match of cleaned.matchAll(pattern)) {
      const left = BigInt(match[1]);
      const op = match[2];
      const right = BigInt(match[3]);
      const folded = evaluateConstantOp(op, left, right);
      if (folded === null) continue;
      issueCounter += 1;
      issues.push({
        id: `constant_folding-${issueCounter}`,
        category: "constant_folding",
        severity: "low",
        title: "PyTeal constant expression can be folded",
        description: `${match[0]} always evaluates to ${folded}.`,
        line_reference: `line ${index + 1}`,
        lines: [index + 1],
        suggested_fix: `Replace it with Int(${folded}).`,
        estimated_savings: "~2 opcode budget saved",
      });
    }
  });

  return issues;
}

function analyzePyTealUnnecessaryBranches(code: string): AnalysisIssue[] {
  const issues: AnalysisIssue[] = [];
  const flattened = code.replace(/\s+/g, " ");
  const matches = [...flattened.matchAll(/\.ElseIf\(([^)]*(?:\([^)]*\)[^)]*)*)\)/g)];
  const seen = new Map<string, number>();
  let issueCounter = 0;

  matches.forEach((match) => {
    const condition = match[1].trim();
    if (seen.has(condition)) {
      issueCounter += 1;
      issues.push({
        id: `unnecessary_branch-${issueCounter}`,
        category: "unnecessary_branch",
        severity: "high",
        title: "Duplicate ElseIf condition",
        description: `ElseIf(${condition.slice(0, 60)}${condition.length > 60 ? "..." : ""}) repeats an earlier branch and is unreachable.`,
        line_reference: "N/A",
        lines: [],
        suggested_fix: "Remove the duplicate ElseIf branch or merge its logic.",
        estimated_savings: "~5+ opcode budget saved",
      });
      return;
    }
    seen.set(condition, 1);
  });

  return issues;
}

function estimatePyTealOpcodeCounts(code: string): Record<string, number> {
  const counts: Record<string, number> = {};
  const add = (name: string, n = 1) => {
    counts[name] = (counts[name] ?? 0) + n;
  };

  const globalMatches = code.match(/App\.globalGet\s*\(/g)?.length ?? 0;
  const localMatches = code.match(/App\.localGet\s*\(/g)?.length ?? 0;
  const txnMatches = code.match(/Txn\.[A-Za-z_]+\(\)/g)?.length ?? 0;
  const assertMatches = code.match(/\bAssert\s*\(/g)?.length ?? 0;
  const returnMatches = code.match(/\bReturn\s*\(/g)?.length ?? 0;
  const ifMatches = code.match(/\.Then\s*\(/g)?.length ?? 0;

  add("app.global_get", globalMatches);
  add("app.local_get", localMatches);
  add("txn.field", txnMatches);
  add("assert", assertMatches);
  add("return", returnMatches);
  add("branch", ifMatches);

  return counts;
}

function analyzePyTeal(code: string): StaticAnalysis {
  const globalData = extractPyTealExpressionReads(
    code,
    /App\.globalGet\s*\(\s*([^)]+?)\s*\)/g
  );
  const localData = extractPyTealExpressionReads(
    code,
    /App\.localGet\s*\(\s*([^)]+?)\s*\)/g
  );

  const issues: AnalysisIssue[] = [
    ...analyzeRepeatedReads(
      globalData.counts,
      "repeated_global_get",
      globalData.linesByKey
    ),
    ...analyzeRepeatedReads(
      localData.counts,
      "repeated_local_get",
      localData.linesByKey
    ),
    ...analyzePyTealDuplicateComputations(code),
    ...analyzePyTealConstantFolding(code),
    ...analyzePyTealUnnecessaryBranches(code),
  ];

  const opcodeCounts = estimatePyTealOpcodeCounts(code);
  const totalOpcodes = Object.values(opcodeCounts).reduce((sum, n) => sum + n, 0);
  const nonEmptyLines = code.split("\n").filter((line) => stripComments(line).trim().length > 0);

  return {
    input_type: "pyteal",
    program_size: {
      lines: nonEmptyLines.length,
      instructions: nonEmptyLines.length,
      bytes: Buffer.byteLength(code, "utf8"),
    },
    opcode_counts: opcodeCounts,
    global_get_reads: globalData.counts,
    local_get_reads: localData.counts,
    total_opcodes: totalOpcodes,
    issues,
    efficiency_score: scoreFromIssues(issues, Math.max(totalOpcodes, nonEmptyLines.length)),
  };
}

function scoreFromIssues(issues: AnalysisIssue[], instructionCount: number): number {
  if (instructionCount === 0) return 100;

  const weights: Record<IssueSeverity, number> = {
    low: 2,
    medium: 5,
    high: 10,
  };

  const penalty = issues.reduce((sum, issue) => sum + weights[issue.severity], 0);
  const normalizedPenalty = Math.min(
    90,
    Math.round((penalty / Math.max(instructionCount / 2, 1)) * 10)
  );
  return Math.max(10, 100 - normalizedPenalty);
}

export function analyzeCode(code: string): StaticAnalysis {
  const inputType = detectInputType(code);

  if (inputType === "pyteal") return analyzePyTeal(code);
  if (inputType === "teal") return analyzeTeal(code);

  const trimmed = code.trim();
  const nonEmptyLines = trimmed.split("\n").filter((line) => stripComments(line).trim().length > 0);
  return {
    input_type: "unknown",
    program_size: {
      lines: nonEmptyLines.length,
      instructions: nonEmptyLines.length,
      bytes: Buffer.byteLength(trimmed, "utf8"),
    },
    opcode_counts: {},
    global_get_reads: {},
    local_get_reads: {},
    total_opcodes: 0,
    issues: [],
    efficiency_score: 50,
  };
}

export function staticIssuesToReportIssues(
  issues: AnalysisIssue[],
  startId = 1
): Array<{
  id: number;
  severity: IssueSeverity;
  line_reference: string;
  title: string;
  description: string;
  suggested_fix: string;
  estimated_savings: string;
  category: IssueCategory;
}> {
  return issues.map((issue, index) => ({
    id: startId + index,
    severity: issue.severity,
    line_reference: issue.line_reference,
    title: issue.title,
    description: issue.description,
    suggested_fix: issue.suggested_fix,
    estimated_savings: issue.estimated_savings,
    category: issue.category,
  }));
}
