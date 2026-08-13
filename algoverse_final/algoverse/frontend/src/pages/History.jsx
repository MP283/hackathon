function History({ walletAddress }) {
    let entries = [];
    if (walletAddress) {
      try {
        entries = JSON.parse(
          localStorage.getItem(`teal_optimizer_history:${walletAddress}`) || "[]"
        );
      } catch {
        entries = [];
      }
    }
  
    return (
      <div className="history">
        <h1 className="page-title">Optimization History</h1>
        <p className="subtitle">
          Review past TEAL contract analysis reports and efficiency scores for
          your connected wallet.
        </p>
  
        {!walletAddress ? (
          <div className="banner info">Connect your wallet to view your history.</div>
        ) : entries.length === 0 ? (
          <div className="banner info">No reports yet — run an analysis in Workspace first.</div>
        ) : (
          <div className="history-table-wrap">
            <div className="history-table-header">
              <span>Analyzed Contracts</span>
            </div>
            <table className="history-table">
              <thead>
                <tr>
                  <th>Timestamp</th>
                  <th>Snippet</th>
                  <th>Efficiency Score</th>
                  <th>Transaction</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((entry, i) => (
                  <tr key={i}>
                    <td>{new Date(entry.timestamp).toLocaleString()}</td>
                    <td className="mono">{entry.snippet}</td>
                    <td className="score-cell">{entry.score}/100</td>
                    <td>
                      {entry.txId ? (
                        <a
                          href={`https://lora.algokit.io/testnet/transaction/${entry.txId}`}
                          target="_blank"
                          rel="noreferrer"
                        >
                          View →
                        </a>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }
  
  export default History;