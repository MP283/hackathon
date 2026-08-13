import type { IssueCategory, StaticAnalysis } from "./analyzer";

export interface OptimizationProposal {
  id: string;
  optimization: string;
  reason: string;
  estimated_improvement: string;
  original_snippet: string;
  optimized_snippet: string;
  category: IssueCategory;
}

export interface CodeOptimization {
  original_code: string;
  optimized_code: string;
  proposals: OptimizationProposal[];
  has_changes: boolean;
  source: "deterministic" | "ai" | "deterministic+ai";
}

interface InstructionLine {
  index: number;
  raw: string;
  indent: string;
  opcode: string | null;
  args: string[];
  trailingComment: string;
}

const CONSTANT_OPS = new Set(["+", "-", "*", "/", "%", "==", "!=", "<", ">", "<=", ">="]);

function stripInlineComment(line: string): { code: string; comment: string } {
  let code = "";
  let comment = "";
  let inString = false;
  let quote = "";

  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    const next = line[i + 1];
    if (!inString && ch === "/" && next === "/") {
      comment = line.slice(i);
      break;
    }
    if (!inString && (ch === '"' || ch === "'")) {
      inString = true;
      quote = ch;
      code += ch;
      continue;
    }
    if (inString && ch === quote && line[i - 1] !== "\\") {
      inString = false;
      quote = "";
      code += ch;
      continue;
    }
    code += ch;
  }

  return { code: code.trimEnd(), comment };
}

function parseInstructionLine(line: string): InstructionLine | null {
  if (!line.trim()) return null;

  const indent = line.match(/^\s*/)?.[0] ?? "";
  const { code, comment } = stripInlineComment(line);
  const trimmed = code.trim();
  if (!trimmed) return null;

  const labelOnly = trimmed.endsWith(":") && !trimmed.includes(" ");
  if (labelOnly) {
    return {
      index: -1,
      raw: line,
      indent,
      opcode: null,
      args: [],
      trailingComment: comment,
    };
  }

  const tokens = trimmed.split(/\s+/);
  return {
    index: -1,
    raw: line,
    indent,
    opcode: tokens[0].toLowerCase(),
    args: tokens.slice(1),
    trailingComment: comment,
  };
}

function formatInstruction(line: InstructionLine): string {
  if (!line.opcode) return line.raw;

  const body = [line.opcode, ...line.args].join(" ");
  const comment = line.trailingComment ? ` ${line.trailingComment}` : "";
  return `${line.indent}${body}${comment}`;
}

function rebuildCode(lines: string[]): string {
  return lines.join("\n").replace(/\n+$/, "");
}

function getInstructionLines(lines: string[]): InstructionLine[] {
  const result: InstructionLine[] = [];
  lines.forEach((raw, index) => {
    const parsed = parseInstructionLine(raw);
    if (!parsed || !parsed.opcode) return;
    result.push({ ...parsed, index, raw });
  });
  return result;
}

function parseIntLiteral(token: string): bigint | null {
  const lower = token.toLowerCase();
  if (/^-?\d+$/.test(lower) || lower.startsWith("0x")) {
    try {
      return BigInt(lower);
    } catch {
      return null;
    }
  }
  return null;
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

function removeLineAt(lines: string[], index: number): void {
  lines.splice(index, 1);
}

function insertAfter(lines: string[], index: number, content: string): void {
  lines.splice(index + 1, 0, content);
}

function replaceLine(lines: string[], index: number, content: string): void {
  lines[index] = content;
}

function applyRemoveDupPop(lines: string[], proposals: OptimizationProposal[]): void {
  const instructions = () => getInstructionLines(lines);
  let changed = true;

  while (changed) {
    changed = false;
    const current = instructions();
    for (let i = 0; i < current.length - 1; i += 1) {
      const a = current[i];
      const b = current[i + 1];
      if (a.opcode !== "dup" || b.opcode !== "pop") continue;

      const originalSnippet = `${lines[a.index]}\n${lines[b.index]}`;
      removeLineAt(lines, b.index);
      removeLineAt(lines, a.index);

      proposals.push({
        id: `proposal-${proposals.length + 1}`,
        optimization: "Remove redundant stack operations",
        reason: "A dup immediately followed by pop pushes and discards the same value.",
        estimated_improvement: "2 fewer opcode executions",
        original_snippet: originalSnippet,
        optimized_snippet: "// removed redundant dup/pop",
        category: "redundant_stack",
      });

      changed = true;
      break;
    }
  }
}

function applyConstantFolding(lines: string[], proposals: OptimizationProposal[]): void {
  let changed = true;

  while (changed) {
    changed = false;
    const current = getInstructionLines(lines);
    for (let i = 0; i < current.length - 2; i += 1) {
      const a = current[i];
      const b = current[i + 1];
      const c = current[i + 2];
      if (a.opcode !== "int" || b.opcode !== "int" || !c.opcode || !CONSTANT_OPS.has(c.opcode)) {
        continue;
      }

      const left = parseIntLiteral(a.args[0] ?? "");
      const right = parseIntLiteral(b.args[0] ?? "");
      if (left === null || right === null) continue;

      const folded = evaluateConstantOp(c.opcode, left, right);
      if (folded === null) continue;

      const originalSnippet = `${lines[a.index]}\n${lines[b.index]}\n${lines[c.index]}`;
      const replacement = `${a.indent}int ${folded}${a.trailingComment ? ` ${a.trailingComment}` : ""}`;

      removeLineAt(lines, c.index);
      removeLineAt(lines, b.index);
      replaceLine(lines, a.index, replacement);

      proposals.push({
        id: `proposal-${proposals.length + 1}`,
        optimization: "Fold constant expression",
        reason: `${a.opcode} ${a.args.join(" ")}, ${b.opcode} ${b.args.join(" ")}, ${c.opcode} always evaluates to ${folded}.`,
        estimated_improvement: "2 fewer opcode executions",
        original_snippet: originalSnippet,
        optimized_snippet: replacement.trim(),
        category: "constant_folding",
      });

      changed = true;
      break;
    }
  }
}

function countGlobalReadsInLines(lines: string[]): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const line of getInstructionLines(lines)) {
    if (line.opcode !== "global" || line.args.length === 0) continue;
    const key = line.args.join(" ");
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

function applyCacheGlobalReads(lines: string[], proposals: OptimizationProposal[]): void {
  const globalReads = countGlobalReadsInLines(lines);
  let scratchSlot = 0;
  const keyToSlot = new Map<string, number>();

  for (const [key, count] of Object.entries(globalReads)) {
    if (count <= 1) continue;
    keyToSlot.set(key, scratchSlot);
    scratchSlot += 1;
  }

  if (keyToSlot.size === 0) return;

  const current = getInstructionLines(lines);
  const firstOccurrence = new Map<string, number>();

  for (const line of current) {
    if (line.opcode !== "global") continue;
    const key = line.args.join(" ");
    if (!keyToSlot.has(key) || firstOccurrence.has(key)) continue;
    firstOccurrence.set(key, line.index);
  }

  const insertions: Array<{ index: number; content: string; key: string; slot: number }> = [];
  const replacements: Array<{ index: number; content: string; key: string; slot: number }> = [];

  for (const line of getInstructionLines(lines)) {
    if (line.opcode !== "global") continue;
    const key = line.args.join(" ");
    const slot = keyToSlot.get(key);
    if (slot === undefined) continue;

    const firstIndex = firstOccurrence.get(key);
    if (firstIndex === line.index) {
      insertions.push({
        index: line.index,
        content: `${line.indent}store ${slot}  // cache global ${key}`,
        key,
        slot,
      });
    } else {
      replacements.push({
        index: line.index,
        content: `${line.indent}load ${slot}${line.trailingComment ? ` ${line.trailingComment}` : "  // cached global " + key}`,
        key,
        slot,
      });
    }
  }

  insertions.sort((a, b) => b.index - a.index).forEach((entry) => {
    insertAfter(lines, entry.index, entry.content);
  });

  replacements.forEach((entry) => {
    const adjustedIndex =
      entry.index +
      insertions.filter((insertion) => insertion.index < entry.index).length;
    replaceLine(lines, adjustedIndex, entry.content);
  });

  for (const [key, slot] of keyToSlot.entries()) {
    const count = globalReads[key] ?? 0;
    const originalReads = Array.from({ length: Math.min(count, 3) }, () => `global ${key}`).join("\n...");
    proposals.push({
      id: `proposal-${proposals.length + 1}`,
      optimization: "Cache repeated state read",
      reason: `Global key "${key}" is read ${count} times.`,
      estimated_improvement: `${count - 1} fewer global reads`,
      original_snippet: `${originalReads}\n...`,
      optimized_snippet: `global ${key}\nstore ${slot}\n...\nload ${slot}\n...`,
      category: "repeated_global_get",
    });
  }
}

function isSubstantiveInstruction(line: InstructionLine): boolean {
  if (!line.opcode) return false;
  return ["txn", "gtxn", "global", "local", "int", "byte", "load", "store", "balance"].includes(
    line.opcode
  );
}

function applyRemoveDuplicateBlocks(lines: string[], proposals: OptimizationProposal[]): void {
  let changed = true;

  while (changed) {
    changed = false;
    const current = getInstructionLines(lines);
    const seen = new Map<string, number>();

    for (let windowSize = 4; windowSize >= 3; windowSize -= 1) {
      for (let i = 0; i <= current.length - windowSize; i += 1) {
        const chunk = current.slice(i, i + windowSize);
        if (chunk.some((line) => ["bnz", "bz", "return", "err"].includes(line.opcode ?? ""))) {
          continue;
        }
        if (!chunk.some(isSubstantiveInstruction)) continue;

        const key = chunk.map((line) => [line.opcode, ...line.args].join(" ")).join("\n");
        const firstStart = seen.get(key);
        if (firstStart === undefined) {
          seen.set(key, i);
          continue;
        }

        const duplicateLines = chunk.map((line) => lines[line.index]);
        const originalSnippet = duplicateLines.join("\n");

        for (let removeIndex = chunk.length - 1; removeIndex >= 0; removeIndex -= 1) {
          removeLineAt(lines, chunk[removeIndex].index);
        }

        proposals.push({
          id: `proposal-${proposals.length + 1}`,
          optimization: "Remove duplicate computation",
          reason: "The same instruction sequence appears more than once.",
          estimated_improvement: `${windowSize} fewer opcode executions`,
          original_snippet: originalSnippet,
          optimized_snippet: "// duplicate block removed; reuse cached result",
          category: "duplicate_computation",
        });

        changed = true;
        break;
      }
      if (changed) break;
    }
  }
}

function applyCacheRepeatedTxnFields(lines: string[], proposals: OptimizationProposal[]): void {
  const current = getInstructionLines(lines);
  const txnCounts = new Map<string, number[]>();

  current.forEach((line) => {
    if (line.opcode !== "txn" || line.args.length === 0) return;
    const field = line.args.join(" ");
    const indices = txnCounts.get(field) ?? [];
    indices.push(line.index);
    txnCounts.set(field, indices);
  });

  let scratchSlot = 10;
  for (const [field, indices] of txnCounts.entries()) {
    if (indices.length <= 1) continue;

    const firstIndex = indices[0];
    const firstLine = parseInstructionLine(lines[firstIndex])!;
    insertAfter(
      lines,
      firstIndex,
      `${firstLine.indent}store ${scratchSlot}  // cache txn ${field}`
    );

    const originalSnippet = indices
      .slice(0, Math.min(indices.length, 3))
      .map((index) => lines[index + (index > firstIndex ? 1 : 0)])
      .join("\n");

    for (let i = 1; i < indices.length; i += 1) {
      const adjustedIndex = indices[i] + 1;
      const line = parseInstructionLine(lines[adjustedIndex])!;
      replaceLine(
        lines,
        adjustedIndex,
        `${line.indent}load ${scratchSlot}${line.trailingComment ? ` ${line.trailingComment}` : `  // cached txn ${field}`}`
      );
    }

    proposals.push({
      id: `proposal-${proposals.length + 1}`,
      optimization: "Cache repeated transaction field",
      reason: `Txn field "${field}" is loaded ${indices.length} times.`,
      estimated_improvement: `${indices.length - 1} fewer txn field reads`,
      original_snippet: `${originalSnippet}\n...`,
      optimized_snippet: `txn ${field}\nstore ${scratchSlot}\n...\nload ${scratchSlot}`,
      category: "duplicate_computation",
    });

    scratchSlot += 1;
  }
}

function optimizePyTeal(code: string, analysis: StaticAnalysis): CodeOptimization {
  const proposals: OptimizationProposal[] = [];
  let optimized = code;
  let proposalCounter = 0;

  for (const [key, count] of Object.entries(analysis.global_get_reads)) {
    if (count <= 1) continue;

    const cacheVar = `${key.replace(/[^a-zA-Z0-9_]/g, "_")}_cache`;
    const declaration = `${cacheVar} = ScratchVar(TealType.uint64)`;
    if (!optimized.includes(declaration)) {
      optimized = optimized.replace(
        /(def approval_program\(\):\s*\n)/,
        `$1    ${declaration}\n`
      );
    }

    const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`App\\.globalGet\\(${escapedKey}\\)`, "g");
    let seen = 0;
    optimized = optimized.replace(pattern, () => {
      seen += 1;
      if (seen === 1) {
        return `App.globalGet(${key})  # first read; store in ${cacheVar} when compiling`;
      }
      return `${cacheVar}.load()`;
    });

    proposalCounter += 1;
    proposals.push({
      id: `proposal-${proposalCounter}`,
      optimization: "Cache repeated state read",
      reason: `App.globalGet(${key}) appears ${count} times.`,
      estimated_improvement: `${count - 1} fewer global reads`,
      original_snippet: `App.globalGet(${key})\n...\nApp.globalGet(${key})`,
      optimized_snippet: `App.globalGet(${key})\n${cacheVar}.store(...)\n...\n${cacheVar}.load()`,
      category: "repeated_global_get",
    });
  }

  return {
    original_code: code,
    optimized_code: optimized,
    proposals,
    has_changes: optimized !== code,
    source: "deterministic",
  };
}

function optimizeTeal(code: string, analysis: StaticAnalysis): CodeOptimization {
  const lines = code.split("\n");
  const proposals: OptimizationProposal[] = [];

  applyRemoveDupPop(lines, proposals);
  applyConstantFolding(lines, proposals);
  applyRemoveDuplicateBlocks(lines, proposals);
  applyCacheGlobalReads(lines, proposals);
  applyCacheRepeatedTxnFields(lines, proposals);

  const optimized = rebuildCode(lines);

  return {
    original_code: code,
    optimized_code: optimized,
    proposals,
    has_changes: optimized !== code,
    source: "deterministic",
  };
}

export function optimizeCode(code: string, analysis: StaticAnalysis): CodeOptimization {
  if (analysis.input_type === "pyteal") {
    return optimizePyTeal(code, analysis);
  }

  if (analysis.input_type === "teal") {
    return optimizeTeal(code, analysis);
  }

  return {
    original_code: code,
    optimized_code: code,
    proposals: [],
    has_changes: false,
    source: "deterministic",
  };
}

export function buildSideBySidePreview(originalCode: string, optimizedCode: string, maxLines = 18): string {
  const originalLines = originalCode.split("\n").slice(0, maxLines);
  const optimizedLines = optimizedCode.split("\n").slice(0, maxLines);
  const width = 28;

  const header = `${"ORIGINAL".padEnd(width)}OPTIMIZED`;
  const body = Array.from(
    { length: Math.max(originalLines.length, optimizedLines.length) },
    (_, index) => {
      const left = (originalLines[index] ?? "").slice(0, width - 1).padEnd(width);
      const right = (optimizedLines[index] ?? "").slice(0, width - 1);
      return `${left}${right}`;
    }
  );

  return [header, ...body].join("\n");
}
