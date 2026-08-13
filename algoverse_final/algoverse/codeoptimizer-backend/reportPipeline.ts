import Groq from "groq-sdk";
import {
  analyzeCode,
  type AnalysisIssue,
  type IssueCategory,
  type StaticAnalysis,
} from "./analyzer";
import { computeOptimizationMetrics, type OptimizationMetrics } from "./metrics";
import { optimizeCode, type CodeOptimization } from "./optimizer";
import { validateTeal, type TealValidationResult } from "./validator";

export type ConfidenceLevel = "high" | "medium" | "low";
export type PipelineStageStatus = "complete" | "fallback" | "skipped";

export interface PipelineStage {
  name: string;
  label: string;
  status: PipelineStageStatus;
  detail: string;
}

export interface SlmFindingEnrichment {
  finding_id: string;
  explanation: string;
  severity: "low" | "medium" | "high";
  priority: number;
  optimization_suggestion: string;
  optimized_snippet: string;
  reasoning: string;
  confidence: ConfidenceLevel;
  estimated_impact: string;
}

export interface SlmEnrichmentResult {
  overall_summary: string;
  efficiency_score?: number;
  estimated_total_savings?: string;
  finding_explanations: SlmFindingEnrichment[];
}

export interface EnrichedIssue {
  id: number;
  finding_id: string;
  category: IssueCategory;
  severity: "low" | "medium" | "high";
  priority: number;
  line_reference: string;
  title: string;
  description: string;
  explanation: string;
  optimization_suggestion: string;
  optimized_snippet: string;
  reasoning: string;
  confidence: ConfidenceLevel;
  estimated_impact: string;
  suggested_fix: string;
  estimated_savings: string;
  source: "static+slm" | "static";
}

export interface FinalReport {
  pipeline: PipelineStage[];
  overall_summary: string;
  efficiency_score: number;
  total_issues: number;
  estimated_total_savings: string;
  deterministic_findings: AnalysisIssue[];
  issues: EnrichedIssue[];
  static_analysis: StaticAnalysis;
  optimization_metrics: OptimizationMetrics;
  code_optimization: CodeOptimization;
  slm_status: "complete" | "fallback";
  teal_validation?: TealValidationResult;
}

const SLM_SYSTEM_PROMPT = `You are a TEAL/PyTeal optimization explainer for Algorand.

You do NOT discover new issues. You ONLY explain and prioritize findings already produced by a deterministic static analyzer.

CRITICAL RULES:
- Do not invent optimization opportunities that are not supported by the supplied code or analyzer results.
- Every item in finding_explanations MUST reference an existing finding_id from the provided deterministic findings.
- Do not add finding_explanations for IDs that were not supplied.
- If no deterministic findings were supplied, return an empty finding_explanations array and a positive summary.
- Keep optimized_snippet grounded in the supplied code and deterministic optimization proposals.
- Use confidence "high" only when the deterministic analyzer directly supports the finding.

Return ONLY valid JSON (no markdown fences) matching this schema:
{
  "overall_summary": string,
  "efficiency_score": number,
  "estimated_total_savings": string,
  "finding_explanations": [
    {
      "finding_id": string,
      "explanation": string,
      "severity": "low" | "medium" | "high",
      "priority": number,
      "optimization_suggestion": string,
      "optimized_snippet": string,
      "reasoning": string,
      "confidence": "high" | "medium" | "low",
      "estimated_impact": string
    }
  ]
}`;

function severityPriority(severity: AnalysisIssue["severity"]): number {
  if (severity === "high") return 1;
  if (severity === "medium") return 2;
  return 3;
}

function findMatchingProposal(
  issue: AnalysisIssue,
  codeOptimization: CodeOptimization
) {
  return (
    codeOptimization.proposals.find((proposal) => proposal.category === issue.category) ??
    codeOptimization.proposals.find((proposal) =>
      issue.title.toLowerCase().includes(proposal.optimization.toLowerCase().slice(0, 12))
    )
  );
}

function buildDeterministicContext(
  code: string,
  analysis: StaticAnalysis,
  metrics: OptimizationMetrics,
  codeOptimization: CodeOptimization
): string {
  return JSON.stringify(
    {
      instruction:
        "Explain only the deterministic findings below. Do not invent unsupported optimizations.",
      submitted_code: code,
      static_analysis: {
        input_type: analysis.input_type,
        efficiency_score: analysis.efficiency_score,
        program_size: analysis.program_size,
        opcode_counts: analysis.opcode_counts,
        global_get_reads: analysis.global_get_reads,
        local_get_reads: analysis.local_get_reads,
      },
      optimization_metrics: metrics,
      deterministic_findings: analysis.issues.map((issue) => ({
        finding_id: issue.id,
        category: issue.category,
        severity: issue.severity,
        title: issue.title,
        description: issue.description,
        line_reference: issue.line_reference,
        lines: issue.lines,
        suggested_fix: issue.suggested_fix,
        estimated_savings: issue.estimated_savings,
      })),
      deterministic_optimization_proposals: codeOptimization.proposals.map((proposal) => ({
        proposal_id: proposal.id,
        category: proposal.category,
        optimization: proposal.optimization,
        reason: proposal.reason,
        estimated_improvement: proposal.estimated_improvement,
        original_snippet: proposal.original_snippet,
        optimized_snippet: proposal.optimized_snippet,
      })),
      optimized_code_preview: codeOptimization.has_changes
        ? codeOptimization.optimized_code.split("\n").slice(0, 40).join("\n")
        : code,
    },
    null,
    2
  );
}

function buildStaticFallbackEnrichment(
  issue: AnalysisIssue,
  codeOptimization: CodeOptimization
): SlmFindingEnrichment {
  const proposal = findMatchingProposal(issue, codeOptimization);
  let optimizedSnippet = proposal?.optimized_snippet ?? issue.suggested_fix;

  if (issue.category === "repeated_global_get") {
    const keyMatch = issue.title.match(/Repeated global read:\s*(.+)$/i);
    const key = keyMatch?.[1]?.trim();
    if (key) {
      optimizedSnippet = `global ${key}\nstore 0\n...\nload 0`;
    }
  }

  if (issue.category === "redundant_stack") {
    optimizedSnippet = proposal?.optimized_snippet ?? "// remove redundant dup/pop or swap sequence";
  }

  return {
    finding_id: issue.id,
    explanation: issue.description,
    severity: issue.severity,
    priority: severityPriority(issue.severity),
    optimization_suggestion: issue.suggested_fix,
    optimized_snippet: optimizedSnippet,
    reasoning: "Derived directly from deterministic static analysis.",
    confidence: "high",
    estimated_impact: issue.estimated_savings,
  };
}

export function mergeDeterministicWithSlm(
  analysis: StaticAnalysis,
  codeOptimization: CodeOptimization,
  slm?: SlmEnrichmentResult | null
): EnrichedIssue[] {
  const enrichmentById = new Map<string, SlmFindingEnrichment>();

  for (const item of slm?.finding_explanations ?? []) {
    if (!analysis.issues.some((issue) => issue.id === item.finding_id)) continue;
    enrichmentById.set(item.finding_id, item);
  }

  const merged = analysis.issues.map((issue, index) => {
    const fallback = buildStaticFallbackEnrichment(issue, codeOptimization);
    const enriched = enrichmentById.get(issue.id) ?? fallback;

    return {
      id: index + 1,
      finding_id: issue.id,
      category: issue.category,
      severity: enriched.severity ?? issue.severity,
      priority: enriched.priority ?? severityPriority(issue.severity),
      line_reference: issue.line_reference,
      title: issue.title,
      description: issue.description,
      explanation: enriched.explanation || issue.description,
      optimization_suggestion: enriched.optimization_suggestion || issue.suggested_fix,
      optimized_snippet: enriched.optimized_snippet || fallback.optimized_snippet,
      reasoning: enriched.reasoning || fallback.reasoning,
      confidence: enriched.confidence || "high",
      estimated_impact: enriched.estimated_impact || issue.estimated_savings,
      suggested_fix: enriched.optimization_suggestion || issue.suggested_fix,
      estimated_savings: enriched.estimated_impact || issue.estimated_savings,
      source: enrichmentById.has(issue.id) ? "static+slm" : "static",
    } as EnrichedIssue;
  });

  return merged.sort((a, b) => a.priority - b.priority).map((issue, index) => ({
    ...issue,
    id: index + 1,
  }));
}

function buildSummary(
  analysis: StaticAnalysis,
  slm?: SlmEnrichmentResult | null,
  slmStatus: FinalReport["slm_status"] = "fallback"
): string {
  if (slm?.overall_summary) return slm.overall_summary;
  if (analysis.issues.length === 0) {
    return "Deterministic analysis found no supported optimization opportunities in this code.";
  }
  if (slmStatus === "fallback") {
    return `Deterministic analysis found ${analysis.issues.length} supported issue(s). SLM explanation was unavailable; static findings are shown below.`;
  }
  return `Deterministic analysis found ${analysis.issues.length} supported issue(s); SLM explanations are included below.`;
}

function buildPipelineStages(
  analysis: StaticAnalysis,
  codeOptimization: CodeOptimization,
  slmStatus: FinalReport["slm_status"],
  issueCount: number
): PipelineStage[] {
  return [
    {
      name: "static_analyzer",
      label: "Static Analyzer",
      status: "complete",
      detail: `${analysis.issues.length} deterministic finding(s)`,
    },
    {
      name: "deterministic_findings",
      label: "Deterministic Findings",
      status: "complete",
      detail: `${analysis.issues.length} grounded issue(s)`,
    },
    {
      name: "deterministic_optimization",
      label: "Optimization Engine",
      status: codeOptimization.has_changes ? "complete" : "skipped",
      detail: codeOptimization.has_changes
        ? `${codeOptimization.proposals.length} rewrite proposal(s)`
        : "No automatic rewrite produced",
    },
    {
      name: "slm_enrichment",
      label: "SLM Explanation",
      status: slmStatus === "complete" ? "complete" : "fallback",
      detail:
        slmStatus === "complete"
          ? "Explanations grounded in analyzer output"
          : "Static fallback explanations used",
    },
    {
      name: "final_report",
      label: "Final Report",
      status: "complete",
      detail: `${issueCount} enriched issue(s)`,
    },
  ];
}

export async function runSlmEnrichment(
  groq: Groq,
  code: string,
  analysis: StaticAnalysis,
  metrics: OptimizationMetrics,
  codeOptimization: CodeOptimization
): Promise<{ result: SlmEnrichmentResult | null; status: FinalReport["slm_status"] }> {
  if (!process.env.GROQ_API_KEY) {
    return { result: null, status: "fallback" };
  }

  try {
    const response = await groq.chat.completions.create({
      model: "llama-3.1-8b-instant",
      messages: [
        { role: "system", content: SLM_SYSTEM_PROMPT },
        {
          role: "user",
          content: buildDeterministicContext(code, analysis, metrics, codeOptimization),
        },
      ],
      temperature: 0.1,
    });

    const raw = response.choices[0].message.content ?? "";
    const cleaned = raw.replace(/```json|```/g, "").trim();
    const parsed = JSON.parse(cleaned) as SlmEnrichmentResult;

    return { result: parsed, status: "complete" };
  } catch (error) {
    console.error("SLM enrichment failed:", error);
    return { result: null, status: "fallback" };
  }
}

export async function buildFinalReport(groq: Groq, code: string): Promise<FinalReport> {
  const staticAnalysis = analyzeCode(code);
  const optimizationMetrics = computeOptimizationMetrics(code, staticAnalysis);
  let codeOptimization = optimizeCode(code, staticAnalysis);
  let tealValidation: TealValidationResult | undefined;

  if (staticAnalysis.input_type === "teal" && codeOptimization.has_changes) {
    tealValidation = await validateTeal(codeOptimization.optimized_code);
    if (tealValidation.status === "invalid") {
      codeOptimization = {
        ...codeOptimization,
        optimized_code: code,
        has_changes: false,
        proposals: [],
      };
    }
  }

  const { result: slmResult, status: slmStatus } = await runSlmEnrichment(
    groq,
    code,
    staticAnalysis,
    optimizationMetrics,
    codeOptimization
  );

  const issues = mergeDeterministicWithSlm(staticAnalysis, codeOptimization, slmResult);
  const staticScore = staticAnalysis.efficiency_score;
  const slmScore =
    typeof slmResult?.efficiency_score === "number" ? slmResult.efficiency_score : staticScore;
  const efficiencyScore =
    slmStatus === "complete"
      ? Math.round((staticScore + slmScore) / 2)
      : staticScore;

  const estimatedTotalSavings =
    slmResult?.estimated_total_savings ||
    `~${optimizationMetrics.breakdown.estimated_savings.opcode_budget} opcode budget saved`;

  return {
    pipeline: buildPipelineStages(staticAnalysis, codeOptimization, slmStatus, issues.length),
    overall_summary: buildSummary(staticAnalysis, slmResult, slmStatus),
    efficiency_score: efficiencyScore,
    total_issues: issues.length,
    estimated_total_savings: estimatedTotalSavings,
    deterministic_findings: staticAnalysis.issues,
    issues,
    static_analysis: staticAnalysis,
    optimization_metrics: optimizationMetrics,
    code_optimization: codeOptimization,
    slm_status: slmStatus,
    teal_validation: tealValidation,
  };
}
