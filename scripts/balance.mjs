// Muestra el balance de SOL de cualquier cuenta.
//
// Uso (desde la raíz del proyecto):
//   node scripts/balance.mjs <PUBKEY>
//   node scripts/balance.mjs            # sin argumento: usa el faucet de web/.env.local
//
// Variables opcionales:
//   RPC_URL   Endpoint del validador. Por defecto http://127.0.0.1:8899
import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } from "@solana/web3.js";

const RPC_URL = process.env.RPC_URL || "http://127.0.0.1:8899";

function faucetPubkey() {
  const envPath = path.resolve(process.cwd(), "web/.env.local");
  const line = fs
    .readFileSync(envPath, "utf8")
    .split(/\r?\n/)
    .find((l) => l.startsWith("FAUCET_SECRET_KEY="));
  if (!line) throw new Error("FAUCET_SECRET_KEY no está en web/.env.local");
  const arr = JSON.parse(line.slice("FAUCET_SECRET_KEY=".length).trim());
  return Keypair.fromSecretKey(Uint8Array.from(arr)).publicKey;
}

async function main() {
  const arg = process.argv[2];
  const pubkey = arg ? new PublicKey(arg) : faucetPubkey();

  const connection = new Connection(RPC_URL, "confirmed");
  const lamports = await connection.getBalance(pubkey);

  console.log("RPC    :", RPC_URL);
  console.log("Cuenta :", pubkey.toBase58(), arg ? "" : "(faucet)");
  console.log("Balance:", lamports / LAMPORTS_PER_SOL, "SOL", `(${lamports} lamports)`);
}

main().catch((e) => {
  console.error("ERROR:", e.message || e);
  process.exit(1);
});
