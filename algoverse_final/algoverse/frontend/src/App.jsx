import { useState, useEffect } from "react";
import Landing from "./pages/Landing";
import Workspace from "./pages/Workspace";
import History from "./pages/History";
import Report from "./pages/Report";
import Docs from "./pages/Docs";
import AgentPlayground from "./pages/AgentPlayground";
import { connectPeraWallet, reconnectPeraWallet, disconnectPeraWallet } from "./peraSigner";
import "./App.css";
import "./pages.css";

function App() {
  const [page, setPage] = useState("landing"); // landing | workspace | agent | reports | history | docs
  const [walletAddress, setWalletAddress] = useState(null);
  const [connecting, setConnecting] = useState(false);

  useEffect(() => {
    reconnectPeraWallet().then((address) => {
      if (address) setWalletAddress(address);
    });
  }, []);

  const connectWallet = async () => {
    setConnecting(true);
    try {
      const address = await connectPeraWallet();
      setWalletAddress(address);
    } catch (err) {
      console.error(err);
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = () => {
    disconnectPeraWallet();
    setWalletAddress(null);
  };

  return (
    <div className="app-shell">
      <header className="site-nav">
        <nav className="navbar">
          <span className="brand" onClick={() => setPage("landing")}>
            ALGO_OPTIMIZER
          </span>

          <div className="nav-links">
            <span className={page === "workspace" ? "active" : ""} onClick={() => setPage("workspace")}>
              Workspace
            </span>
            <span className={page === "agent" ? "active" : ""} onClick={() => setPage("agent")}>
              Agent Playground
            </span>
            <span className={page === "reports" ? "active" : ""} onClick={() => setPage("reports")}>
              Reports
            </span>
            <span className={page === "history" ? "active" : ""} onClick={() => setPage("history")}>
              History
            </span>
            <span className={page === "docs" ? "active" : ""} onClick={() => setPage("docs")}>
              Docs
            </span>
          </div>
          <div className="nav-actions">
            {walletAddress ? (
              <button className="connect-btn connected" onClick={handleDisconnect}>
                {walletAddress.slice(0, 6)}...{walletAddress.slice(-4)}
              </button>
            ) : (
              <button className="connect-btn" onClick={connectWallet} disabled={connecting}>
                {connecting ? "Connecting..." : "Connect Wallet"}
              </button>
            )}
          </div>
        </nav>
      </header>

      <div className="page-body">
        {page === "landing" && (
          <Landing onStart={() => setPage("workspace")} onViewSample={() => setPage("reports")} />
        )}
        {page === "workspace" && (
          <Workspace walletAddress={walletAddress} onNeedWallet={connectWallet} />
        )}
        {page === "agent" && <AgentPlayground />}
        {page === "reports" && <Report onAnalyzeAnother={() => setPage("workspace")} />}
        {page === "history" && <History walletAddress={walletAddress} />}
        {page === "docs" && <Docs />}
      </div>
    </div>
  );
}

export default App;