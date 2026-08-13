import { PeraWalletConnect } from "@perawallet/connect";
import algosdk from "algosdk";

export const peraWallet = new PeraWalletConnect();

export async function connectPeraWallet() {
  const accounts = await peraWallet.connect();
  peraWallet.connector?.on("disconnect", () => {
    console.log("Pera Wallet disconnected");
  });
  return accounts[0];
}

export async function reconnectPeraWallet() {
  try {
    const accounts = await peraWallet.reconnectSession();
    if (accounts.length) {
      peraWallet.connector?.on("disconnect", () => {
        console.log("Pera Wallet disconnected");
      });
      return accounts[0];
    }
    return null;
  } catch {
    return null;
  }
}

export function disconnectPeraWallet() {
  peraWallet.disconnect();
}

export function createPeraSigner(address) {
  return {
    address,
    signTransactions: async (txns, indexesToSign) => {
      const decoded = txns.map((t) => algosdk.decodeUnsignedTransaction(t));

      const txnGroup = decoded.map((txn, i) => {
        const shouldSign = !indexesToSign || indexesToSign.includes(i);
        return shouldSign ? { txn } : { txn, signers: [] };
      });

      const signedResult = await peraWallet.signTransaction([txnGroup]);

      const result = new Array(txns.length).fill(null);
      let signedIdx = 0;
      for (let i = 0; i < txns.length; i++) {
        const shouldSign = !indexesToSign || indexesToSign.includes(i);
        if (shouldSign) {
          result[i] = signedResult[signedIdx];
          signedIdx++;
        }
      }
      return result;
    },
  };
}