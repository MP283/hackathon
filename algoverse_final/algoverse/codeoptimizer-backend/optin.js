require("dotenv").config();
const algosdk = require("algosdk");
const ALGOD_SERVER = "https://testnet-api.algonode.cloud";
const USDC_ASSET_ID = 10458941;
const PRIVATE_KEY_B64 = process.env.AVM_PRIVATE_KEY;

async function optIn() {
  const algodClient = new algosdk.Algodv2("", ALGOD_SERVER, "");

  const sk = new Uint8Array(Buffer.from(PRIVATE_KEY_B64, "base64"));
  const addr = algosdk.encodeAddress(sk.slice(32)).toString();

  console.log("Using address:", addr);

  const suggestedParams = await algodClient.getTransactionParams().do();

  const optInTxn = algosdk.makeAssetTransferTxnWithSuggestedParamsFromObject({
    sender: addr,
    receiver: addr,
    amount: 0,
    assetIndex: USDC_ASSET_ID,
    suggestedParams,
  });

  const signedTxn = optInTxn.signTxn(sk);
  const { txId } = await algodClient.sendRawTransaction(signedTxn).do();

  console.log("Opt-in transaction sent! TxID:", txId);
  await algosdk.waitForConfirmation(algodClient, txId, 4);
  console.log("✅ Opted in to USDC successfully.");
}

optIn().catch(console.error);