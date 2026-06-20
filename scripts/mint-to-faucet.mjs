// Rellena la ATA del FAUCET con un SPL token YA existente, acuñando saldo nuevo.
//
// Por qué: el faucet reparte la stablecoin con un `transferChecked` DESDE su
// propia ATA. Si esa ATA está a 0, la entrega revienta con el Token error 0x1
// ("insufficient funds"). Lo normal es fondear el faucet AL CREAR el token (ver
// createToken en web/lib/solana.ts, que acuña saldo extra al faucet). Este
// script es el plan B para rellenar un mint existente sin pasar por la web.
//
// A diferencia de scripts/fund-faucet.mjs (que CREA un token cuya autoridad es
// el propio faucet), aquí el token ya existe y su autoridad suele ser tu wallet
// de Backpack. Para acuñar hay que firmar con esa MINT AUTHORITY: expórtala a
// un fichero JSON (array de 64 bytes, formato Solana CLI) y pásala por
// MINT_AUTHORITY_KEYPAIR. Si el faucet fuese la autoridad, no hace falta.
//
// Uso (desde la raíz del proyecto):
//   node scripts/mint-to-faucet.mjs <MINT> <CANTIDAD>
//   MINT_AUTHORITY_KEYPAIR=/ruta/keypair.json node scripts/mint-to-faucet.mjs <MINT> 1000000
//
// Variables opcionales:
//   RPC_URL                Endpoint de la red. Por defecto https://api.devnet.solana.com
//   MINT_AUTHORITY_KEYPAIR Fichero JSON de la mint authority. Si se omite, se
//                          usa la keypair del faucet (solo si es la autoridad).
import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import {
  getMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const MINT_ARG = process.argv[2];
const AMOUNT_ARG = Number(process.argv[3]);

function fail(msg) {
  console.error("ERROR:", msg);
  process.exit(1);
}

/** Lee un array de 64 bytes (formato Solana CLI) y devuelve la Keypair. */
function keypairFromArray(arr, label) {
  if (!Array.isArray(arr) || arr.length !== 64)
    fail(`${label} debe ser un array de 64 bytes (tiene ${arr?.length}).`);
  return Keypair.fromSecretKey(Uint8Array.from(arr));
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
  return keypairFromArray(arr, "FAUCET_SECRET_KEY");
}

/** Keypair desde un fichero JSON (array de 64 bytes, formato Solana CLI). */
function loadKeypairFile(file) {
  if (!fs.existsSync(file)) fail(`No existe el fichero de keypair: ${file}`);
  let arr;
  try {
    arr = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch {
    fail(`El keypair ${file} no es un array JSON válido.`);
  }
  return keypairFromArray(arr, `El keypair ${file}`);
}

async function main() {
  if (!MINT_ARG)
    fail("Falta el MINT. Uso: node scripts/mint-to-faucet.mjs <MINT> <CANTIDAD>");
  if (!Number.isFinite(AMOUNT_ARG) || AMOUNT_ARG <= 0)
    fail("La cantidad debe ser un número positivo.");

  let mint;
  try {
    mint = new PublicKey(MINT_ARG);
  } catch {
    fail(`MINT inválido: ${MINT_ARG}`);
  }

  const connection = new Connection(RPC_URL, "confirmed");
  const faucet = loadFaucetKeypair();

  // La mint authority es quien firma la acuñación.
  const authority = process.env.MINT_AUTHORITY_KEYPAIR
    ? loadKeypairFile(process.env.MINT_AUTHORITY_KEYPAIR)
    : faucet;

  const mintInfo = await getMint(connection, mint);
  const onchainAuth = mintInfo.mintAuthority?.toBase58() || null;

  console.log("RPC      :", RPC_URL);
  console.log("Mint     :", mint.toBase58());
  console.log("Faucet   :", faucet.publicKey.toBase58());
  console.log("Autoridad:", authority.publicKey.toBase58());
  console.log("Decimales:", mintInfo.decimals);

  if (!onchainAuth)
    fail("El mint no tiene mintAuthority: ya no se puede acuñar más.");
  if (onchainAuth !== authority.publicKey.toBase58()) {
    fail(
      `La keypair indicada NO es la mint authority del token.\n` +
        `  Autoridad on-chain: ${onchainAuth}\n` +
        `  Expórtala desde tu wallet y pásala con MINT_AUTHORITY_KEYPAIR=/ruta/keypair.json`
    );
  }

  // ATA del faucet (la crea/paga el faucet con su SOL).
  const ata = await getOrCreateAssociatedTokenAccount(
    connection,
    faucet,
    mint,
    faucet.publicKey
  );
  console.log("ATA faucet:", ata.address.toBase58());

  const baseUnits = BigInt(Math.round(AMOUNT_ARG * 10 ** mintInfo.decimals));
  const sig = await mintTo(
    connection,
    faucet, // paga la comisión
    mint,
    ata.address,
    authority, // firma la acuñación
    baseUnits
  );

  console.log("Sig      :", sig);
  console.log(
    `\nOK ✔  Acuñados ${AMOUNT_ARG} al faucet. Verifica con: node scripts/faucet-tokens.mjs`
  );
}

main().catch((e) => fail(e.message || e));
