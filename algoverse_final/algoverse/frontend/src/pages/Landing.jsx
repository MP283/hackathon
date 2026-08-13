function Landing({ onStart, onViewSample }) {
  return (
    <div className="landing">
      <section className="lp-hero full-bleed">
        <div className="lp-hero-glow" aria-hidden="true" />
        <div className="lp-hero-grid" aria-hidden="true" />
        <div className="lp-hero-inner">
          <div className="lp-badge">
            <span className="lp-badge-dot" />
            Protocol v2.1 Online
          </div>
          <h1 className="lp-title">TEAL Optimizer</h1>
          <p className="lp-subtitle">
            AI-powered optimization reports for TEAL/PyTeal — paid per request, settled
            instantly on Algorand.
          </p>
          <div className="lp-hero-actions">
            <button className="lp-btn-primary" onClick={onStart}>
              Start Analyzing
              <svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path
                  d="M3.5 8h9m0 0L8.5 4m4 4-4 4"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            <button className="lp-btn-secondary" onClick={onViewSample}>View Sample Report</button>
          </div>
        </div>
      </section>

      <section className="lp-how">
        <h2 className="how-title">How it works</h2>
        <p className="how-subtitle">Frictionless smart contract analysis in three steps.</p>

        <div className="how-grid">
          <div className="how-card">
            <div className="how-card-icon">
              <svg viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path
                  d="M7 5.5 2.5 10 7 14.5M13 5.5l4.5 4.5-4.5 4.5"
                  stroke="currentColor"
                  strokeWidth="1.4"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <div className="how-card-deco" aria-hidden="true">
              <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
                <path
                  d="M24 6c-6 0-8 3-8 8v6c0 3-2 4-4 4 2 0 4 1 4 4v6c0 5 2 8 8 8M40 6c6 0 8 3 8 8v6c0 3 2 4 4 4-2 0-4 1-4 4v6c0 5-2 8-8 8"
                  stroke="currentColor"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <h3>1. Paste code</h3>
            <p>
              Input your unoptimized TEAL or PyTeal smart contract into our secure, sandboxed
              editor environment.
            </p>
          </div>

          <div className="how-card">
            <div className="how-card-icon">
              <svg viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
                <rect x="2.5" y="5" width="15" height="11" rx="2" stroke="currentColor" strokeWidth="1.4" />
                <path d="M2.5 8.5h15" stroke="currentColor" strokeWidth="1.4" />
                <circle cx="14" cy="12.2" r="1.1" fill="currentColor" />
              </svg>
            </div>
            <div className="how-card-deco" aria-hidden="true">
              <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
                <rect x="8" y="20" width="48" height="28" rx="4" stroke="currentColor" strokeWidth="3" />
                <circle cx="32" cy="34" r="8" stroke="currentColor" strokeWidth="3" />
              </svg>
            </div>
            <h3>2. Pay $0.01 USDC</h3>
            <p>
              Micro-transactions settled instantly on Algorand. Connect your wallet and sign
              the request with minimal friction.
            </p>
          </div>

          <div className="how-card">
            <div className="how-card-icon">
              <svg viewBox="0 0 20 20" fill="none" xmlns="http://www.w3.org/2000/svg">
                <circle cx="10" cy="10" r="7.5" stroke="currentColor" strokeWidth="1.4" />
                <path d="M6.8 10.2l2 2 4.4-4.6" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>
            <div className="how-card-deco" aria-hidden="true">
              <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
                <rect x="10" y="10" width="44" height="44" rx="6" stroke="currentColor" strokeWidth="3" />
                <path d="M20 40v-8M32 40V22M44 40v-14" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
              </svg>
            </div>
            <h3>3. Get report</h3>
            <p>
              Receive AI-driven architectural suggestions, opcode reductions, and security
              vulnerability scans in seconds.
            </p>
          </div>
        </div>
      </section>

      <div className="lp-powered full-bleed">
        <div className="lp-powered-inner">
          <span className="lp-powered-item">
            <svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path
                d="M8 1.5 13.5 3.6v3.9c0 3.4-2.3 6.4-5.5 7.3-3.2-.9-5.5-3.9-5.5-7.3V3.6L8 1.5Z"
                stroke="currentColor"
                strokeWidth="1.2"
                strokeLinejoin="round"
              />
              <path d="M5.7 8.1 7.3 9.7l3-3.4" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            Powered by x402
          </span>
          <span className="lp-powered-dot">•</span>
          <span className="lp-powered-item">
            <svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
              <circle cx="8" cy="3" r="1.6" stroke="currentColor" strokeWidth="1.1" />
              <circle cx="3" cy="12.5" r="1.6" stroke="currentColor" strokeWidth="1.1" />
              <circle cx="13" cy="12.5" r="1.6" stroke="currentColor" strokeWidth="1.1" />
              <path d="M8 4.6v3.2m0 0-3.6 3M8 7.8l3.6 3" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
            </svg>
            Algorand TestNet
          </span>
          <span className="lp-powered-dot">•</span>
          <span className="lp-powered-item">
            <svg viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path d="M2 6.2 8 2l6 4.2-6 8-6-8Z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
              <path d="M2 6.2h12M8 2v12.2" stroke="currentColor" strokeWidth="1.2" />
            </svg>
            GoPlausible Facilitator
          </span>
        </div>
      </div>

      <div className="lp-footer-wrap full-bleed">
        <div className="footer">
          <span>© 2026 ALGO_OPTIMIZER. Technical protocol for Algorand developers.</span>
          <span>
            <a href="#">Documentation</a>
            <a href="https://github.com" target="_blank" rel="noreferrer">
              GitHub
            </a>
            <a href="#">Community Discord</a>
            <a href="#">Security Policy</a>
          </span>
        </div>
      </div>
    </div>
  );
}

export default Landing;