import { useRef } from "react";

export default function CodeEditor({ value, onChange, placeholder, rows = 20 }) {
  const gutterRef = useRef(null);
  const textareaRef = useRef(null);
  const lineCount = value ? value.split("\n").length : 1;

  const syncScroll = () => {
    if (gutterRef.current && textareaRef.current) {
      gutterRef.current.scrollTop = textareaRef.current.scrollTop;
    }
  };

  return (
    <div className="code-editor">
      <div className="code-editor-gutter" ref={gutterRef} aria-hidden="true">
        {Array.from({ length: lineCount }, (_, i) => (
          <div key={i} className="code-editor-gutter-line">
            {i + 1}
          </div>
        ))}
      </div>
      <textarea
        ref={textareaRef}
        className="code-editor-input"
        value={value}
        onChange={onChange}
        onScroll={syncScroll}
        placeholder={placeholder}
        spellCheck={false}
        rows={rows}
      />
    </div>
  );
}