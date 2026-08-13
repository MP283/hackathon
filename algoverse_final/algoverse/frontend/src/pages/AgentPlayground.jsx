import { useMemo, useState } from "react";

const API_BASE = import.meta.env.VITE_API_BASE_URL || "http://localhost:4022";
const EXPLORER_TX_URL = "https://lora.algokit.io/testnet/transaction";

const DEMO_CODE = `#pragma version 8

txn Amount
dup
pop
int 1000
>=

txn Receiver
global CurrentApplicationAddress
==
txn Receiver
global CurrentApplicationAddress
==
&&

int 5
int 5
-
int 0
==
&&

int pay
return`;

const EVENTS = {
  agent_decision: { label: "Agent decision", icon: "🤖" },
  adoption_decision: { label: "Recommendation", icon: "🤖" },
  request_sent: { label: "Request sent", icon: "→" },
  payment_required: { label: "402 Payment Required", icon: "$" },
  payment_policy_approved: { label: "Payment policy approved", icon: "✓" },
  payment_signed: { label: "Payment signed", icon: "✓" },
  payment_submitted: { label: "Payment submitted", icon: "→" },
  payment_verified: { label: "Facilitator verified", icon: "✓" },
  settlement_confirmed: { label: "Settlement confirmed", icon: "✓" },
  retrying: { label: "Retrying paid request", icon: "→" },
  report_received: { label: "Report received", icon: "✓" },
  error: { label: "Agent error", icon: "!" },
};

function StageLog({ events }) {
  return (
    <div className="agent-log">
      {events.length === 0 ? (
        <div className="agent-log-empty">Waiting for the agent to start…</div>
      ) : (
        events.map((event, index) => {
          const meta = EVENTS[event.name] || { label: event.name, icon: "·" };
          return (
            <div key={`${event.timestamp}-${index}`} className={`agent-log-row ${event.name === "error" ? "error" : ""}`}>
              <span className="agent-log-time">{new Date(event.timestamp).toLocaleTimeString()}</span>
              <span className="agent-log-icon">{meta.icon}</span>
              <span className="agent-log-label">{meta.label}</span>
              {event.detail && <span className="agent-log-detail">{event.detail}</span>}
            </div>
          );
        })
      )}
    </div>
  );
}

function Metric({ label, metric }) {
  if (!metric) return null;
  return (
    <div className="agent-metric">
      <div className="agent-metric-label">{label}</div>
      <div className="agent-metric-value">
        {metric.before?.value} → <strong>{metric.after?.value}</strong>{metric.unit ? ` ${metric.unit}` : ""}
      </div>
      <div className="agent-metric-delta">
        {metric.delta_percent > 0 ? `↓ ${metric.delta_percent}% projected` : "No projected change"}
      </div>
    </div>
  );
}

function downloadOptimizedCode(code, filename = "contract.optimized.teal") {
  const blob = new Blob([code], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

export default function AgentPlayground() {
  const [code, setCode] = useState(DEMO_CODE);
  const [events, setEvents] = useState([]);
  const [result, setResult] = useState(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [applied, setApplied] = useState(false);
  const [showDiff, setShowDiff] = useState(false);

  const lastEvent = events[events.length - 1];
  const report = result?.report;
  const receipt = result?.receipt;
  const validation = report?.teal_validation;
  const optimizedCode = report?.code_optimization?.optimized_code;
  const canApprove = Boolean(
    result?.action === "recommended" &&
    optimizedCode &&
    validation?.status === "validated" &&
    !applied,
  );

  const statusText = useMemo(() => {
    if (error) return "Agent run failed";
    if (running) return lastEvent?.name === "payment_required" ? "Awaiting autonomous payment" : "Agent running";
    if (canApprove) return "Awaiting human approval";
    if (applied) return "Optimized contract applied";
    if (result) return "Agent run complete";
    return "Ready to run";
  }, [error, running, result, lastEvent, canApprove, applied]);

  async function runAgent() {
    setRunning(true);
    setEvents([]);
    setResult(null);
    setError("");
    setApplied(false);
    setShowDiff(false);

    try {
      const response = await fetch(`${API_BASE}/api/agent-demo`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || `Agent demo failed with HTTP ${response.status}`);
      setEvents(body.events || []);
      setResult(body);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setRunning(false);
    }
  }

  function approveAndApply() {
    if (!optimizedCode) return;
    downloadOptimizedCode(optimizedCode, "contract.optimized.teal");
    setApplied(true);
  }

  function rejectOptimization() {
    setApplied(false);
    setResult((current) => current ? { ...current, action: "kept_original", postDecision: { ...current.postDecision, useOptimized: false, reason: "Human rejected the proposed optimization." } } : current);
  }

  return (
    <div className="agent-playground">
      <div className="agent-hero">
        <div>
          <div className="landing badge">AUTONOMOUS x402 CLIENT</div>
          <h1 className="page-title">Agent Playground</h1>
          <p className="subtitle">
            Watch an autonomous developer agent decide whether to spend $0.01, complete the real x402 payment flow,
            validate the optimized TEAL, and then ask for human approval before applying it.
          </p>
        </div>
        <div className={`agent-status agent-status-${error ? "error" : running ? "running" : canApprove ? "ready" : result ? "complete" : "ready"}`}>
          <span className="agent-status-dot" /> {statusText}
        </div>
      </div>

      <div className="agent-grid">
        <section className="agent-card agent-code-card">
          <div className="section-header">
            <div>
              <h2>Calling Agent</h2>
              <p className="agent-card-subtitle">Agent #01 · dedicated Algorand Testnet wallet</p>
            </div>
            <span className="agent-price">$0.01 / call</span>
          </div>
          <textarea className="agent-code-input" value={code} onChange={(e) => setCode(e.target.value)} spellCheck={false} />
          <div className="agent-actions">
            <button className="load-example-btn" onClick={() => setCode(DEMO_CODE)} disabled={running}>Load demo contract</button>
            <button className="analyze-btn agent-run-btn" onClick={runAgent} disabled={running || !code.trim()}>
              {running ? "Agent running…" : "Run Agent →"}
            </button>
          </div>
        </section>

        <section className="agent-card">
          <div className="section-header">
            <div>
              <h2>Live Agent Activity</h2>
              <p className="agent-card-subtitle">Real x402 lifecycle events from the backend Agent Client</p>
            </div>
          </div>
          <StageLog events={events} />
        </section>
      </div>

      {error && <div className="banner error agent-error">{error}</div>}

      {result && report && (
        <section className="agent-result">
          <div className="agent-result-header">
            <div>
              <div className="landing badge">REPORT RECEIVED</div>
              <h2>Optimization Result</h2>
            </div>
            <div className="agent-score">{report.efficiency_score}/100</div>
          </div>

          <div className="agent-payment-strip">
            <div><span>AGENT DECISION</span><strong>{result.decision?.shouldOptimize ? "Optimize" : "Skip"}</strong></div>
            <div><span>PAYMENT</span><strong>{result.payment?.amount || "No payment"}</strong></div>
            <div><span>SETTLEMENT</span><strong>{receipt?.success ? "Confirmed" : "No settlement"}</strong></div>
          </div>

          <div className="agent-decision-card">
            <div>
              <div className="agent-receipt-label">DEVELOPER AGENT REASONING</div>
              <div className="agent-receipt-copy">{result.decision?.reason || "No initial decision returned."}</div>
            </div>
            <div className={`agent-adoption ${result.action === "recommended" ? "accepted" : result.action === "kept_original" ? "kept" : "skipped"}`}>
              {result.action === "recommended" ? "✓ OPTIMIZATION RECOMMENDED" : result.action === "kept_original" ? "↺ ORIGINAL CONTRACT KEPT" : "— OPTIMIZATION SKIPPED"}
              {result.postDecision?.reason && <small>{result.postDecision.reason}</small>}
            </div>
          </div>

          <div className="agent-metrics-grid">
            <Metric label="Gas efficiency" metric={report.optimization_metrics?.gas_efficiency} />
            <Metric label="Memory / state" metric={report.optimization_metrics?.memory_state} />
            <Metric label="Program size" metric={report.optimization_metrics?.program_size} />
          </div>

          <div className="agent-receipt">
            <div>
              <div className="agent-receipt-label">TRANSACTION-LINKED RECEIPT</div>
              <div className="agent-receipt-copy">The report arrived only after the x402 payment settled.</div>
            </div>
            {receipt?.transaction ? (
              <a href={`${EXPLORER_TX_URL}/${receipt.transaction}`} target="_blank" rel="noreferrer" className="agent-tx-link">
                {receipt.transaction} ↗
              </a>
            ) : (
              <span>Receipt unavailable</span>
            )}
          </div>

          <div className="agent-validation">
            <div>
              <span className={`validation-dot ${validation?.status === "validated" ? "ok" : validation?.status === "invalid" ? "bad" : "pending"}`} />
              <strong>Optimized TEAL validation</strong>
            </div>
            <span>{validation?.message || "No TEAL validation was required for this result."}</span>
          </div>

          {optimizedCode && (
            <div className="agent-code-output">
              <div className="section-header">
                <div>
                  <h2>Proposed Optimized Code</h2>
                  <p className="agent-card-subtitle">Nothing changes on disk until you approve it.</p>
                </div>
                <button className="load-example-btn" onClick={() => setShowDiff((v) => !v)}>
                  {showDiff ? "Hide diff" : "View diff"}
                </button>
              </div>

              {showDiff ? (
                <div className="agent-diff-grid">
                  <div><div className="agent-receipt-label">ORIGINAL</div><pre>{code}</pre></div>
                  <div><div className="agent-receipt-label">OPTIMIZED</div><pre>{optimizedCode}</pre></div>
                </div>
              ) : (
                <pre>{optimizedCode}</pre>
              )}

              {validation?.status === "validated" && result.action === "recommended" && !applied && (
                <div className="agent-approval-card">
                  <div>
                    <strong>Human approval required</strong>
                    <p>The agent has recommended this validated optimization. Approve it to download `contract.optimized.teal`.</p>
                  </div>
                  <div className="agent-actions">
                    <button className="load-example-btn" onClick={rejectOptimization}>Reject</button>
                    <button className="analyze-btn agent-run-btn" onClick={approveAndApply}>Approve & Apply →</button>
                  </div>
                </div>
              )}

              {applied && (
                <div className="agent-approval-success">
                  ✓ Approved. `contract.optimized.teal` was downloaded. Your original contract was not overwritten.
                </div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}