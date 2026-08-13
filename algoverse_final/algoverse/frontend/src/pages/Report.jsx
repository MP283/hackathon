import { useState } from "react";

const SAMPLE_REPORT = {
  contractId: "app_7V2x...91pQ",
  score: 78,
  estSavings: "420 ALGO",
  opcodesSaved: 14,
  generatedAt: "14:32 UTC",
  txUrl: "https://lora.algokit.io/testnet",
  issues: [
    {
      id: "redundant-state-read",
      severity: "high",
      severityLabel: "High Severity",
      title: "Redundant State Read",
      line: "Line 42",
      description:
        'Multiple consecutive `app_global_get` calls for the same key detected. Cache the value in a scratch space variable to reduce computational cost.',
      fix: {
        removed: ['byte "admin"', "app_global_get"],
        added: ['byte "admin"', "app_global_get", "store 0 // cache value"],
      },
    },
    {
      id: "inefficient-math",
      severity: "medium",
      severityLabel: "Medium Severity",
      title: "Inefficient Math Operation",
      line: "Line 128",
      description:
        "Multiplication followed by division can be optimized. Consider reordering operations to prevent potential overflow or precision loss.",
    },
    {
      id: "unused-variable",
      severity: "low",
      severityLabel: "Low Severity",
      title: "Unused Variable",
      line: "Line 210",
      description: "Scratch slot 4 is assigned but never read subsequently in the execution path.",
    },
  ],
};

function GaugeRing({ score, size = 220 }) {
  const stroke = 16;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const arcFraction = 0.75; // 270 of 360 degrees is visible, 90deg gap at bottom
  const trackLength = circumference * arcFraction;
  const gapLength = circumference - trackLength;
  const progressLength = trackLength * Math.min(Math.max(score, 0), 100) / 100;
  const center = size / 2;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <circle
        cx={center}
        cy={center}
        r={radius}
        fill="none"
        stroke="var(--color-bg-panel-alt)"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={`${trackLength} ${gapLength}`}
        transform={`rotate(135 ${center} ${center})`}
      />
      <circle
        cx={center}
        cy={center}
        r={radius}
        fill="none"
        stroke="var(--color-primary)"
        strokeWidth={stroke}
        strokeLinecap="round"
        strokeDasharray={`${progressLength} ${circumference - progressLength}`}
        transform={`rotate(135 ${center} ${center})`}
        style={{ filter: "drop-shadow(0 0 10px rgba(20, 184, 166, 0.55))" }}
      />
    </svg>
  );
}

function SuggestedFix({ fix }) {
  const [copied, setCopied] = useState(false);
  if (!fix) return null;

  const fullText = [
    ...fix.removed.map((l) => `- ${l}`),
    ...fix.added.map((l) => `+ ${l}`),
  ].join("\n");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="fix-block">
      <div className="fix-block-header">
        <span>Suggested Fix</span>
        <button type="button" className="fix-copy-btn" onClick={handleCopy}>
          {copied ? "Copied!" : "Copy"}
        </button>
      </div>
      <pre className="fix-block-body">
        {fix.removed.map((line, i) => (
          <div key={`rm-${i}`} className="fix-line fix-line-removed">
            - {line}
          </div>
        ))}
        {fix.added.map((line, i) => (
          <div key={`add-${i}`} className="fix-line fix-line-added">
            + {line}
          </div>
        ))}
      </pre>
    </div>
  );
}

function InefficiencyCard({ issue }) {
  return (
    <div className={`inefficiency-card severity-${issue.severity}`}>
      <div className="inefficiency-card-header">
        <span className={`severity-pill severity-pill-${issue.severity}`}>
          <span className="severity-pill-dot" />
          {issue.severityLabel}
        </span>
        <span className="inefficiency-line">{issue.line}</span>
      </div>
      <h3 className="inefficiency-title">{issue.title}</h3>
      <p className="inefficiency-desc">{issue.description}</p>
      <SuggestedFix fix={issue.fix} />
    </div>
  );
}

function Report({ report = SAMPLE_REPORT, onAnalyzeAnother }) {
  return (
    <div className="report-page">
      <div className="report-page-header">
        <div>
          <h1 className="page-title">Analysis Report</h1>
          <p className="report-contract-line">
            Contract ID: <span className="report-contract-pill">{report.contractId}</span>
          </p>
        </div>
        <button type="button" className="analyze-another-btn" onClick={onAnalyzeAnother}>
          <svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
            <path
              d="M13.5 8A5.5 5.5 0 1 1 11.8 4M13.5 2v3.2h-3.2"
              stroke="currentColor"
              strokeWidth="1.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          Analyze Another Contract
        </button>
      </div>

      <div className="report-page-layout">
        <div className="score-card">
          <div className="score-card-label">Efficiency Score</div>
          <div className="score-card-gauge">
            <GaugeRing score={report.score} />
            <div className="score-card-gauge-value">
              <div className="score-card-number">{report.score}</div>
              <div className="score-card-denominator">/ 100</div>
            </div>
          </div>

          <div className="score-card-divider" />

          <div className="score-card-stats">
            <div className="score-card-stat">
              <div className="score-card-stat-label">Est. Savings</div>
              <div className="score-card-stat-value primary">{report.estSavings}</div>
            </div>
            <div className="score-card-stat right">
              <div className="score-card-stat-label">Opcodes Saved</div>
              <div className="score-card-stat-value">{report.opcodesSaved}</div>
            </div>
          </div>
        </div>

        <div className="inefficiencies-panel">
          <div className="inefficiencies-heading">Identified Inefficiencies</div>
          <div className="inefficiencies-list">
            {report.issues.map((issue) => (
              <InefficiencyCard key={issue.id} issue={issue} />
            ))}
          </div>
        </div>
      </div>

      <div className="report-status-bar">
        <div className="report-status-left">
          <span className="report-status-icon">
            <svg viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
              <circle cx="10" cy="10" r="8" stroke="currentColor" strokeWidth="1.4" />
              <path d="M6.8 10.2 9 12.4l4.2-4.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
          <div>
            <div className="report-status-title">Analysis Complete</div>
            <div className="report-status-detail">Report generated at {report.generatedAt}</div>
          </div>
        </div>
        <a className="report-status-link" href={report.txUrl} target="_blank" rel="noreferrer">
          View Transaction on Explorer →
        </a>
      </div>
    </div>
  );
}

export default Report;