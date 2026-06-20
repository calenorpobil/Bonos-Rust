// Crea la cuenta de Token Metadata de Metaplex (CreateMetadataAccountV3) para
// un mint, dándole nombre/símbolo on-chain.
//
// Por qué: un SPL token creado solo con `createMint` NO tiene nombre ni símbolo
// en cadena; su único identificador es la dirección de mint. El nombre legible
// vive en una cuenta PDA del programa de Token Metadata de Metaplex. Este script
// crea esa cuenta. Una vez creada, `faucet-tokens.mjs` ya muestra el nombre.
//
// IMPORTANTE: para crear la metadata hay que firmar como la AUTORIDAD DE
// ACUÑACIÓN del mint. El faucet solo es autoridad de SUS mints (los que salen
// con `mintAuthority: FAUCET ✔` en faucet-tokens.mjs). Para los demás no
// tienes la clave y este script fallará a propósito con un mensaje claro.
//
// La instrucción se construye a mano (sin dependencias de Metaplex), igual que
// el resto del proyecto.
//
// Uso (desde la raíz del proyecto):
//   node scripts/create-token-metadata.mjs <mint> "<nombre>" "<SIMBOLO>" [uri]
//
// Ejemplo:
//   node scripts/create-token-metadata.mjs 8S7FCNGej3aBdbCFNPtpRmdsAb1MGXbGrMFLKtUJtsaS "Euro CodeCrypto" "EuroCC"
//
// Variables opcionales:
//   RPC_URL   Endpoint de la red. Por defecto https://api.devnet.solana.com
import fs from "node:fs";
import path from "node:path";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  Transaction,
  TransactionInstruction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";

const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const METADATA_PROGRAM_ID = new PublicKey(
  "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"
);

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

/** PDA de metadata Metaplex para un mint dado. */
function metadataPda(mint) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    METADATA_PROGRAM_ID
  )[0];
}

/** Serializa una string borsh: u32 LE de longitud + bytes UTF-8. */
function borshString(s) {
  const bytes = Buffer.from(s, "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(bytes.length, 0);
  return Buffer.concat([len, bytes]);
}

/**
 * Datos de la instrucción CreateMetadataAccountV3 (discriminador 33).
 * Layout: u8(33) + DataV2 + isMutable(bool) + collectionDetails(Option=None).
 * DataV2 = name + symbol + uri + sellerFeeBasisPoints(u16) +
 *          creators(Option=None) + collection(Option=None) + uses(Option=None).
 */
function buildInstructionData(name, symbol, uri) {
  const sellerFee = Buffer.alloc(2); // 0 bps
  return Buffer.concat([
    Buffer.from([33]), // discriminador CreateMetadataAccountV3
    borshString(name),
    borshString(symbol),
    borshString(uri),
    sellerFee,
    Buffer.from([0]), // creators: None
    Buffer.from([0]), // collection: None
    Buffer.from([0]), // uses: None
    Buffer.from([1]), // isMutable: true
    Buffer.from([0]), // collectionDetails: None
  ]);
}

async function main() {
  const [mintArg, name, symbol, uri = ""] = process.argv.slice(2);
  if (!mintArg || !name || !symbol)
    fail(
      'Uso: node scripts/create-token-metadata.mjs <mint> "<nombre>" "<SIMBOLO>" [uri]'
    );
  if (name.length > 32) fail("El nombre no puede superar 32 caracteres.");
  if (symbol.length > 10) fail("El símbolo no puede superar 10 caracteres.");

  let mint;
  try {
    mint = new PublicKey(mintArg);
  } catch {
    fail(`Mint inválido: ${mintArg}`);
  }

  const connection = new Connection(RPC_URL, "confirmed");
  const faucet = loadFaucetKeypair();

  console.log("RPC    :", RPC_URL);
  console.log("Faucet :", faucet.publicKey.toBase58());
  console.log("Mint   :", mint.toBase58());

  // Comprueba que el faucet es la autoridad de acuñación (si no, no puede firmar).
  const mintInfo = await connection.getParsedAccountInfo(mint);
  if (!mintInfo.value) fail("El mint no existe on-chain.");
  const mintAuthority = mintInfo.value.data?.parsed?.info?.mintAuthority;
  if (mintAuthority !== faucet.publicKey.toBase58())
    fail(
      `El faucet NO es la autoridad de acuñación de este mint ` +
        `(autoridad real: ${mintAuthority ?? "ninguna"}). No puede crear su metadata.`
    );

  // Si ya tiene metadata, no la recreamos.
  const pda = metadataPda(mint);
  const existing = await connection.getAccountInfo(pda);
  if (existing) {
    console.log("\nEste mint YA tiene metadata en", pda.toBase58());
    console.log("(Si quieres cambiar el nombre habría que usar Update, no Create.)");
    return;
  }

  const ix = new TransactionInstruction({
    programId: METADATA_PROGRAM_ID,
    keys: [
      { pubkey: pda, isSigner: false, isWritable: true }, // metadata
      { pubkey: mint, isSigner: false, isWritable: false }, // mint
      { pubkey: faucet.publicKey, isSigner: true, isWritable: false }, // mintAuthority
      { pubkey: faucet.publicKey, isSigner: true, isWritable: true }, // payer
      { pubkey: faucet.publicKey, isSigner: false, isWritable: false }, // updateAuthority
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: buildInstructionData(name, symbol, uri),
  });

  const tx = new Transaction().add(ix);
  console.log(`\nCreando metadata: "${name}" (${symbol})${uri ? ` · ${uri}` : ""}`);
  const sig = await sendAndConfirmTransaction(connection, tx, [faucet], {
    commitment: "confirmed",
  });

  const cluster = RPC_URL.includes("devnet") ? "?cluster=devnet" : "";
  console.log("\nOK ✔  Metadata creada.");
  console.log("Metadata PDA:", pda.toBase58());
  console.log("Sig         :", sig);
  console.log(`Explorer    : https://explorer.solana.com/tx/${sig}${cluster}`);
}

main().catch((e) => fail(e.message || e));
