// Fondea con SOL la cuenta del FAUCET vía requestAirdrop (devnet/localnet).
//
// Por qué: el faucet de la web, en devnet, reparte SOL con un `transfer` DESDE
// su propia cuenta (FAUCET_SOL_SOURCE=transfer). Si esa cuenta está a 0 SOL,
// la entrega falla. Este script le mete SOL pidiendo un airdrop a la red.
//
// OJO: el airdrop de DEVNET está muy capado y suele responder 429. Si falla,
// usa https://faucet.solana.com (selecciona Devnet y pega la pubkey del
// faucet) o el faucet de Alchemy/QuickNode. La pubkey la imprime este script.
//
// Uso (desde la raíz del proyecto):
//   node scripts/airdrop-faucet.mjs            # 2 SOL al faucet (devnet)
//   node scripts/airdrop-faucet.mjs 5          # 5 SOL al faucet
//
// Variables opcionales:
//   RPC_URL   Endpoint de la red. Por defecto https://api.devnet.solana.com
//             (para localnet: RPC_URL=http://127.0.0.1:8899)
import fs from "node:fs";
import path from "node:path";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const AMOUNT = Number(process.argv[2] || 2);

function fail(msg) {
  console.error("ERROR:", msg);
  process.exit(1);
}

/** Keypair del faucet desde FAUCET_SECRET_KEY en web/.env.local. */
function loadFaucetKeypair() {
  const envPath = path.resolve(process.cwd(), "web/.env.local");
  if (!fs.existsSync(envPath))
    fail("No se encontró web/.env.local (ejecuta desde la raíz del proyecto).");
  const line = fs
    .readFileSync(envPath, "utf8")
    .split(/\r?\n/)
    .find((l) => l.startsWith("FAUCET_SECRET_KEY="));
  if (!line) fail("FAUCET_SECRET_KEY no está en web/.env.local.");
  let arr;
  try {
    arr = JSON.parse(line.slice("FAUCET_SECRET_KEY=".length).trim());
  } catch {
    fail("FAUCET_SECRET_KEY no es un array JSON válido.");
  }
  if (!Array.isArray(arr) || arr.length !== 64)
    fail(`FAUCET_SECRET_KEY debe tener 64 bytes (tiene ${arr?.length}).`);
  return Keypair.fromSecretKey(Uint8Array.from(arr));
}

async function main() {
  if (!Number.isFinite(AMOUNT) || AMOUNT <= 0)
    fail("La cantidad de SOL debe ser un número positivo.");

  const connection = new Connection(RPC_URL, "confirmed");
  const faucet = loadFaucetKeypair();
  const pubkey = faucet.publicKey;

  console.log("RPC    :", RPC_URL);
  console.log("Faucet :", pubkey.toBase58());

  const before = await connection.getBalance(pubkey);
  console.log("Antes  :", before / LAMPORTS_PER_SOL, "SOL");

  const lamports = Math.round(AMOUNT * LAMPORTS_PER_SOL);
  let sig;
  try {
    sig = await connection.requestAirdrop(pubkey, lamports);
    const bh = await connection.getLatestBlockhash();
    await connection.confirmTransaction({ signature: sig, ...bh }, "confirmed");
  } catch (e) {
    console.error("\nEl airdrop falló:", e.message || e);
    console.error(
      "Devnet capa los airdrops (429). Usa https://faucet.solana.com\n" +
        "  -> selecciona Devnet y pega esta pubkey: " +
        pubkey.toBase58()
    );
    process.exit(1);
  }

  const after = await connection.getBalance(pubkey);
  console.log("Sig    :", sig);
  console.log("Después:", after / LAMPORTS_PER_SOL, "SOL");
  console.log("\nOK ✔  Faucet fondeado con SOL.");
}

main().catch((e) => fail(e.message || e));
