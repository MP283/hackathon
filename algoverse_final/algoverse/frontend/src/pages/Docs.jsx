function Docs() {
    return (
      <div className="docs">
        <h1 className="page-title">Documentation</h1>
        <p className="subtitle">Quick reference for how ALGO_OPTIMIZER works under the hood.</p>
  
        <div className="docs-section">
          <h3>Payment flow (x402)</h3>
          <p>
            Every request to <code>/api/optimize</code> follows Challenge → Sign
            → Retry → Settle. The server responds with HTTP 402 and payment
            terms; your wallet signs a $0.01 USDC transaction; the request
            retries with proof attached; GoPlausible's facilitator verifies and
            settles on Algorand TestNet.
          </p>
        </div>
  
        <div className="docs-section">
          <h3>Tech stack</h3>
          <p>
            Backend: Node.js + Hono. Payment protocol: x402
            (<code>@x402/fetch</code>, <code>@x402/hono</code>,{" "}
            <code>@x402/avm</code>). Settlement: USDC ASA on Algorand TestNet.
            AI: Groq (Llama 3.1 8B Instant).
          </p>
        </div>
  
        <div className="docs-section">
          <h3>Wallet</h3>
          <p>
            Pera Wallet is required to sign payments. Make sure it's set to
            TestNet and holds test ALGO (fees) and test USDC (payments).
          </p>
        </div>
      </div>
    );
  }
  
  export default Docs;