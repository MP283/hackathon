import { useEffect, useRef, useState } from "react";
import { x402Client } from "@x402/core/client";
import { ExactAvmScheme } from "@x402/avm";
import { wrapFetchWithPayment } from "@x402/fetch";
import { createPeraSigner } from "../peraSigner";
import CopyButton from "../components/CopyButton";
import CodeBlock from "../components/CodeBlock";
import CodeEditor from "../components/CodeEditor";

const TESTNET_NETWORK = "algorand:SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI=";
const API_URL = `${import.meta.env.VITE_API_BASE_URL || "http://localhost:4022"}/api/optimize`;
const ANALYSIS_PRICE = "$0.01 USDC";
const EXPLORER_TX_URL = "https://lora.algokit.io/testnet/transaction";

const PAYMENT_FLOW_STEPS = [
  { id: "analysis", label: "Analysis", detail: ANALYSIS_PRICE },
  { id: "payment_required", label: "x402 Payment Required", detail: "HTTP 402 challenge" },
  { id: "pera_wallet", label: "Pera Wallet", detail: "Approve micropayment" },
  { id: "payment_verified", label: "Payment Verified", detail: "Signed payment attached" },
  { id: "algorand_testnet", label: "Algorand Testnet", detail: "Settlement in progress" },
  { id: "settlement_confirmed", label: "Settlement Confirmed", detail: "Receipt returned" },
  { id: "report", label: "Optimization Report", detail: "Analysis unlocked" },
];

const EXAMPLES = [
  {
    name: "balance_check.teal",
    shortName: "balance_check",
    code: `#pragma version 8
txn Sender
balance
gtxn 0 Fee
global MinTxnFee
>=
&&
txn Amount
dup
pop
int 1000
>=
&&
txn TypeEnum
int pay
==
bnz approve
err

approve:
int 1
return`,
  },
  {
    name: "inefficient_balance_check.teal",
    shortName: "inefficient_check",
    code: `#pragma version 8
txn Sender
balance
gtxn 0 Fee
global MinTxnFee
>=
&&
txn Amount
dup
pop
int 1000
>=
&&
txn Receiver
global CurrentApplicationAddress
==
txn Receiver
global CurrentApplicationAddress
==
&&
&&
int 5
int 5
-
int 0
==
&&
txn TypeEnum
int pay
==
bnz approve
err

approve:
int 1
return`,
  },
];

function getPaymentStepIndex(stepId) {
  return PAYMENT_FLOW_STEPS.findIndex((step) => step.id === stepId);
}

function getPaymentStepStatus(stepId, currentStep, failed) {
  const currentIndex = getPaymentStepIndex(currentStep);
  const stepIndex = getPaymentStepIndex(stepId);
  if (stepIndex < 0 || currentIndex < 0) return "pending";
  if (currentStep === "report") return "complete";
  if (failed && stepIndex === currentIndex) return "error";
  if (stepIndex < currentIndex) return "complete";
  if (stepIndex === currentIndex) return "active";
  return "pending";
}

function createInstrumentedPeraSigner(address, onPaymentStep) {
  const baseSigner = createPeraSigner(address);
  return {
    ...baseSigner,
    signTransactions: async (txns, indexesToSign) => {
      onPaymentStep("pera_wallet");
      const signed = await baseSigner.signTransactions(txns, indexesToSign);
      onPaymentStep("algorand_testnet");
      return signed;
    },
  };
}

function saveToHistory(walletAddress, entry) {
  if (!walletAddress) return;
  const key = `teal_optimizer_history:${walletAddress}`;
  try {
    const existing = JSON.parse(localStorage.getItem(key) || "[]");
    existing.unshift(entry);
    localStorage.setItem(key, JSON.stringify(existing.slice(0, 20)));
  } catch {
    // non-fatal
  }
}

function ScoreRing({ score, size = 120 }) {
  const radius = size === 88 ? 34 : 46;
  const stroke = size === 88 ? 8 : 10;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (score / 100) * circumference;
  const color = score >= 80 ? "#14b8a6" : score >= 50 ? "#f59e0b" : "#ef4444";
  const fontSize = size === 88 ? 20 : 26;
  const center = size / 2;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle cx={center} cy={center} r={radius} fill="none" stroke="#263252" strokeWidth={stroke} />
      <circle
        cx={center}
        cy={center}
        r={radius}
        fill="none"
        stroke={color}
        strokeWidth={stroke}
        strokeDasharray={circumference}
        strokeDashoffset={offset}
        strokeLinecap="round"
        transform={`rotate(-90 ${center} ${center})`}
      />
      <text
        x={center}
        y={center + 5}
        textAnchor="middle"
        fontSize={fontSize}
        fontFamily="var(--font-headline)"
        fill="#e5e9f2"
        fontWeight="700"
      >
        {score}
      </text>
    </svg>
  );
}

function PaymentFlowPanel({ paymentFlow, txId, compact = false }) {
  if (!paymentFlow?.visible) return null;

  return (
    <div className={`payment-flow-panel ${compact ? "compact" : ""}`}>
      {!compact && (
        <div className="section-header">
          <h2>x402 Payment Flow</h2>
        </div>
      )}

      <div className="payment-flow-card">
        {compact ? (
          <div className="payment-flow-compact">
            <span className="payment-flow-compact-label">Payment</span>
            <span className="payment-flow-compact-status">Settled on Algorand Testnet</span>
            {txId && (
              <a
                className="payment-flow-explorer-link"
                href={`${EXPLORER_TX_URL}/${txId}`}
                target="_blank"
                rel="noreferrer"
              >
                View tx
              </a>
            )}
          </div>
        ) : (
          <div className="payment-flow-steps">
            {PAYMENT_FLOW_STEPS.map((step, index) => {
              const status = getPaymentStepStatus(step.id, paymentFlow.step, paymentFlow.failed);
              return (
                <div key={step.id} className="payment-flow-step-wrap">
                  <div className={`payment-flow-step status-${status}`}>
                    <div className="payment-flow-marker">
                      {status === "complete" ? "✓" : status === "active" ? "●" : status === "error" ? "!" : index + 1}
                    </div>
                    <div className="payment-flow-copy">
                      <div className="payment-flow-label">{step.label}</div>
                      <div className="payment-flow-detail">{step.detail}</div>
                    </div>
                  </div>
                  {index < PAYMENT_FLOW_STEPS.length - 1 && <div className="payment-flow-connector" />}
                </div>
              );
            })}
          </div>
        )}

        {!compact && txId && paymentFlow.step === "report" && (
          <div className="payment-flow-receipt">
            <div className="payment-flow-receipt-title">Transaction ID</div>
            <a
              className="payment-flow-explorer-link"
              href={`${EXPLORER_TX_URL}/${txId}`}
              target="_blank"
              rel="noreferrer"
            >
              {txId}
            </a>
            <div className="payment-flow-explorer-note">View on Algorand Explorer</div>
          </div>
        )}

        {paymentFlow.failed && paymentFlow.error && (
          <div className="payment-flow-error">{paymentFlow.error}</div>
        )}
      </div>
    </div>
  );
}

function ReportHero({ report }) {
  const metrics = report.optimization_metrics;
  if (!metrics) return null;

  const rows = [metrics.gas_efficiency, metrics.memory_state, metrics.program_size].filter(Boolean);

  return (
    <div className="report-hero">
      <div className="report-hero-top">
        <div className="report-hero-score">
          <ScoreRing score={report.efficiency_score} size={88} />
          <div>
            <div className="report-hero-kicker">Efficiency Score</div>
            <div className="report-hero-value">{report.efficiency_score}/100</div>
            <div className="savings-badge">{report.estimated_total_savings}</div>
          </div>
        </div>
        <p className="report-hero-summary">{report.overall_summary}</p>
      </div>

      <div className="report-hero-metrics">
        {rows.map((metric) => (
          <div key={metric.label} className="hero-metric-card">
            <div className="hero-metric-title">{metric.label}</div>
            <div className="hero-metric-values">
              <span>{metric.before.value}{metric.unit === "B" ? " B" : ""}</span>
              <span className="hero-metric-arrow">→</span>
              <strong>{metric.after.value}{metric.unit === "B" ? " B" : ""}</strong>
            </div>
            <div className={`hero-metric-delta ${metric.delta > 0 ? "positive" : ""}`}>
              {metric.delta > 0 ? `↓ ${metric.delta_percent}% projected` : "No change"}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function OptimizedCodePanel({ codeOptimization }) {
  if (!codeOptimization) return null;

  const { original_code, optimized_code, has_changes, source } = codeOptimization;
  if (!has_changes) {
    return (
      <div className="report-section">
        <div className="section-header">
          <h2>Optimized Code</h2>
        </div>
        <p className="static-empty">No automatic rewrite was produced for this input.</p>
      </div>
    );
  }

  return (
    <div className="report-section optimized-code-panel">
      <div className="section-header optimized-header">
        <div>
          <h2>Optimized Code</h2>
          <p className="optimized-subtitle">Deterministic rewrite ({source.replace("+", " + ")})</p>
        </div>
        <CopyButton text={optimized_code} label="Copy optimized code" />
      </div>

      <div className="code-compare">
        <CodeBlock code={original_code} label="Original" copyLabel="Copy original" />
        <CodeBlock code={optimized_code} label="Optimized" optimized copyLabel="Copy optimized" />
      </div>
    </div>
  );
}

function IssueCard({ issue }) {
  const explanation = issue.explanation || issue.description;
  const fix = issue.optimization_suggestion || issue.suggested_fix;
  const impact = issue.estimated_impact || issue.estimated_savings;
  const showReasoning =
    issue.reasoning &&
    issue.reasoning !== "Derived directly from deterministic static analysis." &&
    issue.reasoning !== explanation;

  return (
    <div className={`issue issue-${issue.severity}`}>
      <div className="issue-header">
        <span className="severity-badge">{issue.severity}</span>
        {issue.priority != null && <span className="priority-badge">P{issue.priority}</span>}
        <strong>{issue.title}</strong>
        <span className="line-ref">{issue.line_reference}</span>
      </div>

      {explanation && <p className="issue-body">{explanation}</p>}
      {showReasoning && <p className="issue-body muted">{issue.reasoning}</p>}
      {fix && (
        <p className="fix">
          <strong>Suggestion:</strong> {fix}
        </p>
      )}

      {issue.optimized_snippet && (
        <CodeBlock
          code={issue.optimized_snippet}
          label="Suggested snippet"
          optimized
          maxLines={8}
          copyLabel="Copy snippet"
        />
      )}

      {impact && <p className="savings-tag">{impact}</p>}
    </div>
  );
}

function TechnicalDetails({ report }) {
  const topOpcodes = Object.entries(report.static_analysis?.opcode_counts || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);

  return (
    <details className="report-details">
      <summary>Technical details</summary>
      <div className="report-details-body">
        {report.pipeline?.length > 0 && (
          <div className="details-block">
            <h3>Pipeline</h3>
            <div className="pipeline-flow compact-flow">
              {report.pipeline.map((stage) => (
                <span key={stage.name} className={`pipeline-chip status-${stage.status}`}>
                  {stage.label}
                </span>
              ))}
            </div>
            {report.slm_status === "fallback" && (
              <p className="details-note">SLM fallback — static explanations used.</p>
            )}
          </div>
        )}

        {topOpcodes.length > 0 && (
          <div className="details-block">
            <h3>Top opcodes</h3>
            <div className="opcode-list">
              {topOpcodes.map(([name, count]) => (
                <div key={name} className="opcode-row">
                  <span>{name}</span>
                  <strong>{count}</strong>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </details>
  );
}

function Workspace({ walletAddress, onNeedWallet }) {
  const [code, setCode] = useState("");
  const [dirty, setDirty] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [report, setReport] = useState(null);
  const [txId, setTxId] = useState(null);
  const [paymentFlow, setPaymentFlow] = useState({
    visible: false,
    step: "analysis",
    failed: false,
    error: null,
  });
  const [examplesOpen, setExamplesOpen] = useState(false);
  const examplesMenuRef = useRef(null);

  useEffect(() => {
    if (!examplesOpen) return;
    const handleClickOutside = (event) => {
      if (examplesMenuRef.current && !examplesMenuRef.current.contains(event.target)) {
        setExamplesOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [examplesOpen]);

  const updatePaymentStep = (step) => {
    setPaymentFlow((current) => ({
      ...current,
      visible: true,
      step,
      failed: false,
      error: null,
    }));
  };

  const loadExample = (ex) => {
    setCode(ex.code);
    setDirty(false);
    setReport(null);
    setError(null);
    setTxId(null);
    setExamplesOpen(false);
    setPaymentFlow({ visible: false, step: "analysis", failed: false, error: null });
  };

  const handleCodeChange = (e) => {
    setCode(e.target.value);
    setDirty(true);
  };

  const getReport = async () => {
    if (!code.trim()) {
      setError("Please paste some TEAL/PyTeal code first.");
      return;
    }
    if (!walletAddress) {
      setError("Please connect your wallet first.");
      onNeedWallet?.();
      return;
    }

    setLoading(true);
    setError(null);
    setReport(null);
    setTxId(null);
    setPaymentFlow({ visible: true, step: "analysis", failed: false, error: null });

    try {
      updatePaymentStep("analysis");
      updatePaymentStep("payment_required");

      const signer = createInstrumentedPeraSigner(walletAddress, updatePaymentStep);
      const client = new x402Client();
      client.register(TESTNET_NETWORK, new ExactAvmScheme(signer));
      const fetchWithPayment = wrapFetchWithPayment(fetch, client);

      const res = await fetchWithPayment(API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.error || "Something went wrong.");
      }

      updatePaymentStep("settlement_confirmed");

      const data = await res.json();
      setReport(data);

      let resolvedTxId = null;
      const paymentResponseHeader = res.headers.get("payment-response");
      if (paymentResponseHeader) {
        try {
          const decoded = JSON.parse(atob(paymentResponseHeader));
          if (decoded.transaction) resolvedTxId = decoded.transaction;
        } catch {
          // non-fatal
        }
      }
      setTxId(resolvedTxId);
      updatePaymentStep("report");
      setDirty(false);

      saveToHistory(walletAddress, {
        timestamp: new Date().toISOString(),
        snippet: code.trim().split("\n")[0]?.slice(0, 40) || "Untitled snippet",
        score: data.efficiency_score,
        txId: resolvedTxId,
      });
    } catch (err) {
      const message = err.message || "Failed to get report. Please try again.";
      setError(message);
      setPaymentFlow((current) => ({
        ...current,
        visible: true,
        failed: true,
        error: message,
      }));
    } finally {
      setLoading(false);
    }
  };

  const lineCount = code ? code.split("\n").length : 0;

  return (
    <div className="workspace">
      <h1 className="page-title">TEAL Analysis Engine</h1>
      <p className="subtitle">
        Paste your TEAL smart contract code below. Our AI engine will analyze execution paths,
        identify opcode inefficiencies, and suggest gas-optimized alternatives.
      </p>

      {error && <div className="banner error">{error}</div>}

      <PaymentFlowPanel
        paymentFlow={paymentFlow}
        txId={txId}
        compact={Boolean(report && paymentFlow.step === "report")}
      />

      <div className="workspace-grid">
        <div className="ws-main">
          <div className="ws-toolbar">
            <div className="ws-toolbar-title">
              <span className="ws-file-icon">{"<>"}</span>
              contract.teal
              {dirty && (
                <span className="ws-dirty-indicator">
                  <span className="ws-dirty-dot" />
                  Unsaved changes
                </span>
              )}
            </div>
            <div className="ws-toolbar-actions">
              <div className="ws-examples-menu" ref={examplesMenuRef}>
                <button
                  type="button"
                  className="load-example-btn"
                  onClick={() => setExamplesOpen((open) => !open)}
                >
                  Load Example
                </button>
                {examplesOpen && (
                  <div className="ws-examples-dropdown">
                    {EXAMPLES.map((ex) => (
                      <button
                        key={ex.name}
                        className="ws-examples-dropdown-item"
                        title={ex.name}
                        onClick={() => loadExample(ex)}
                      >
                        {ex.shortName || ex.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              {walletAddress ? (
                <span className="ws-wallet-pill">
                  {walletAddress.slice(0, 6)}...{walletAddress.slice(-4)}
                </span>
              ) : (
                <button type="button" className="ws-connect-btn" onClick={onNeedWallet}>
                  Connect Wallet
                </button>
              )}
            </div>
          </div>

          <CodeEditor
            value={code}
            onChange={handleCodeChange}
            placeholder="Paste your TEAL or PyTeal code here..."
            rows={20}
          />

          <div className="ws-editor-footer">
            <CopyButton text={code} label="Copy code" className="copy-code-btn-sm" />
          </div>
        </div>

        <aside className="ws-ready-panel">
          <div className="ws-ready-title">Ready to Optimize?</div>
          <p className="ws-ready-desc">
            Analysis requires a small network fee to process via smart contract.
          </p>
          <div className="ws-price">
            {ANALYSIS_PRICE.replace(" USDC", "")} <span className="ws-price-unit">USDC</span>
          </div>
          <button
            className="analyze-btn"
            onClick={getReport}
            disabled={loading}
          >
            <span className="analyze-btn-icon">⚡</span>
            {loading ? "Working..." : "Get Optimization Report"}
          </button>
          <div className="ws-powered-by">Powered by AlgoOptimizer V2 Engine</div>

          <div className="ws-stats-card">
            <div>
              <span>Estimated Lines</span>
              <strong>{lineCount}</strong>
            </div>
            <div>
              <span>Engine Status</span>
              <strong className="online">● Online</strong>
            </div>
          </div>
        </aside>
      </div>

      {report && (
        <div className="report">
          <ReportHero report={report} />

          <div className="report-section">
            <div className="section-header">
              <h2>Findings ({report.total_issues ?? report.issues?.length ?? 0})</h2>
            </div>
            <div className="issues">
              {report.issues?.length > 0 ? (
                report.issues.map((issue) => <IssueCard key={issue.id} issue={issue} />)
              ) : (
                <p className="static-empty">No supported optimizations found.</p>
              )}
            </div>
          </div>

          <OptimizedCodePanel codeOptimization={report.code_optimization} />
          <TechnicalDetails report={report} />
        </div>
      )}
    </div>
  );
}

export default Workspace;