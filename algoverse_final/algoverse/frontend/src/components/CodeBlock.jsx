import CopyButton from "./CopyButton";

export default function CodeBlock({
  code,
  label,
  optimized = false,
  maxLines = 24,
  copyLabel = "Copy",
}) {
  if (!code) return null;

  const lines = code.split("\n");
  const visible = lines.slice(0, maxLines);
  const truncated = lines.length > maxLines;

  return (
    <div className="code-block-wrap">
      <div className="code-block-header">
        {label && <div className="code-compare-label">{label}</div>}
        <CopyButton text={code} label={copyLabel} className="copy-code-btn-sm" />
      </div>
      <pre className={`code-compare-block ${optimized ? "optimized" : ""}`}>
        {visible.map((line, index) => (
          <div key={`${label}-${index}`} className="code-line">
            <span className="line-no">{index + 1}</span>
            <span>{line || " "}</span>
          </div>
        ))}
        {truncated && <div className="code-truncated">… {lines.length - maxLines} more lines</div>}
      </pre>
    </div>
  );
}
