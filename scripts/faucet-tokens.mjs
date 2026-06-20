// Lista los SPL token accounts del FAUCET: mint, saldo y autoridad de mint.
//
// Por qué: el faucet reparte el stablecoin con un `transferChecked` DESDE su
// propia ATA. Si esa ATA no existe o tiene 0, la entrega revienta con el Token
// program error 0x1 ("insufficient funds"). Esto te dice, sin crear nada, qué
// mints tiene el faucet y con cuánto saldo, y si es la autoridad para acuñar.
//
// Uso (desde la raíz del proyecto):
//   node scripts/faucet-tokens.mjs
//
// Variables opcionales:
//   RPC_URL   Endpoint de la red. Por defecto https://api.devnet.solana.com
import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
// Programa SPL Token clásico (Tokenkeg...).
const TOKEN_PROGRAM_ID = new PublicKey(
  "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA"
);
// Programa de Token Metadata de Metaplex. El nombre/símbolo NO viven en el
// mint, sino en una cuenta PDA derivada de este programa + el mint.
const METADATA_PROGRAM_ID = new PublicKey(
  "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"
);

/** PDA de metadata Metaplex para un mint dado. */
function metadataPda(mint) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    METADATA_PROGRAM_ID
  )[0];
}

/** Lee una string borsh (u32 LE de longitud + bytes) y limpia el padding \0. */
function readBorshString(buf, offset) {
  const len = buf.readUInt32LE(offset);
  const start = offset + 4;
  const raw = buf.slice(start, start + len).toString("utf8");
  return { value: raw.replace(/\0/g, "").trim(), next: start + len };
}

/**
 * Devuelve { name, symbol } de la metadata Metaplex, o null si el token no
 * tiene cuenta de metadata. Parseo manual del layout: key(1) +
 * updateAuthority(32) + mint(32) + name + symbol + uri...
 */
async function fetchTokenMetadata(connection, mint) {
  const info = await connection.getAccountInfo(metadataPda(mint));
  if (!info) return null;
  const data = info.data;
  let offset = 1 + 32 + 32; // key + updateAuthority + mint
  const name = readBorshString(data, offset);
  const symbol = readBorshString(data, name.next);
  return { name: name.value, symbol: symbol.value };
}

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
  const arr = JSON.parse(line.slice("FAUCET_SECRET_KEY=".length).trim());
  return Keypair.fromSecretKey(Uint8Array.from(arr));
}

async function main() {
  const connection = new Connection(RPC_URL, "confirmed");
  const faucet = loadFaucetKeypair().publicKey;

  console.log("RPC    :", RPC_URL);
  console.log("Faucet :", faucet.toBase58());

  const { value } = await connection.getParsedTokenAccountsByOwner(faucet, {
    programId: TOKEN_PROGRAM_ID,
  });

  if (value.length === 0) {
    console.log("\nEl faucet no tiene NINGÚN token account. Nada que repartir.");
    return;
  }

  console.log(`\n${value.length} token account(s):\n`);
  for (const { account } of value) {
    const info = account.data.parsed.info;
    const mint = info.mint;
    const amount = info.tokenAmount.uiAmountString;

    // ¿Es el faucet la autoridad de acuñación de ese mint? (puede reacuñar)
    let authority = "?";
    try {
      const m = await connection.getParsedAccountInfo(new PublicKey(mint));
      const ma = m.value?.data?.parsed?.info?.mintAuthority;
      authority = ma ? (ma === faucet.toBase58() ? "FAUCET ✔" : ma) : "(ninguna)";
    } catch {
      authority = "(mint no encontrado on-chain)";
    }

    // Nombre/símbolo desde la metadata Metaplex (puede no existir).
    let meta = null;
    try {
      meta = await fetchTokenMetadata(connection, new PublicKey(mint));
    } catch {
      meta = null;
    }
    const nombre = meta?.name || "(sin metadata)";
    const simbolo = meta?.symbol ? ` (${meta.symbol})` : "";

    console.log(`nombre: ${nombre}${simbolo}`);
    console.log(`ID/mint: ${mint}`);
    console.log(`saldo : ${amount}`);
    console.log(`mintAuthority: ${authority}`);
    console.log("");
  }
}

main().catch((e) => fail(e.message || e));
