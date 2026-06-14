// Genera un stablecoin (p. ej. EuroCC) cuya AUTORIDAD es el propio FAUCET y
// acuña el supply directamente en la ATA del faucet. Así el faucet reparte su
// propio token sin depender de ninguna wallet de usuario (Phantom), y puede
// rellenarse cuando quiera.
//
// Por qué: el faucet de la web reparte el stablecoin con un `transferChecked`
// DESDE SU PROPIA ATA, así que esa ATA tiene que tener saldo. En vez de mover
// tokens desde la wallet creadora, aquí el faucet es la autoridad y se acuña a
// sí mismo.
//
// Uso (desde la raíz del proyecto, con el validador corriendo):
//   node scripts/fund-faucet.mjs                        # crea EuroCC y acuña
//   STABLE_MINT=<existente> node scripts/fund-faucet.mjs  # acuña más en un mint
//                                                         # cuya autoridad sea el faucet
//
// Variables (todas opcionales). Usan prefijo STABLE_ para NO chocar con
// variables del sistema (p. ej. $NAME, que en algunos shells es el hostname):
//   STABLE_NAME      Nombre del stablecoin.    Por defecto "EuroCC".
//   STABLE_SYMBOL    Símbolo.                   Por defecto el nombre en mayús.
//   STABLE_DECIMALS  Decimales.                 Por defecto 2 (estilo EuroCC/USD).
//   STABLE_SUPPLY    Cantidad legible a acuñar. Por defecto 1000000.
//   STABLE_MINT      Reusar un mint existente cuya autoridad sea el faucet
//                    (acuña más en lugar de crear uno nuevo).
//   REGISTER         "0" para NO registrarlo en la web (Mongo). Por defecto sí.
//   WEB_URL          Base de la API web.        Por defecto http://localhost:3000
//   RPC_URL          Endpoint del validador.    Por defecto http://127.0.0.1:8899
import fs from "node:fs";
import path from "node:path";
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import {
  createMint,
  mintTo,
  getOrCreateAssociatedTokenAccount,
  getMint,
} from "@solana/spl-token";

const RPC_URL = process.env.RPC_URL || "http://127.0.0.1:8899";
const WEB_URL = process.env.WEB_URL || "http://localhost:3000";
const NAME = process.env.STABLE_NAME || "EuroCC";
const SYMBOL = (process.env.STABLE_SYMBOL || NAME).toUpperCase().slice(0, 6);
const DECIMALS = Number(process.env.STABLE_DECIMALS || 2);
const SUPPLY = Number(process.env.STABLE_SUPPLY || 1_000_000);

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

async function registerInWeb(mint) {
  if (process.env.REGISTER === "0") return;
  const doc = {
    mint: mint.toBase58(),
    kind: "stablecoin",
    name: NAME,
    symbol: SYMBOL,
    decimals: DECIMALS,
    supply: SUPPLY,
    creator: faucet.publicKey.toBase58(),
    createdAt: new Date().toISOString(),
  };
  try {
    const r = await fetch(`${WEB_URL}/api/tokens`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(doc),
    });
    if (!r.ok) {
      const e = await r.json().catch(() => ({}));
      console.warn(
        `AVISO: no se pudo registrar en la web (${r.status}): ${e.error || ""}`
      );
      console.warn("Regístralo a mano o crea el token desde la web si hace falta.");
    } else {
      console.log("Registrado en la web (aparecerá en el desplegable del faucet).");
    }
  } catch (e) {
    console.warn("AVISO: la web no responde, no se registró:", e.message);
    console.warn("Arranca la web y vuelve a registrar, o hazlo desde la UI.");
  }
}

let faucet; // accesible en registerInWeb

async function main() {
  const connection = new Connection(RPC_URL, "confirmed");
  faucet = loadFaucetKeypair();

  console.log("RPC      :", RPC_URL);
  console.log("Faucet   :", faucet.publicKey.toBase58());

  const bal = await connection.getBalance(faucet.publicKey);
  if (bal === 0)
    fail(
      "El faucet no tiene SOL para pagar la creación. Airdrop:\n" +
        `  solana airdrop 100 ${faucet.publicKey.toBase58()} --url localhost`
    );

  // 1) Mint: crear uno nuevo (autoridad = faucet) o reusar uno existente.
  let mint;
  if (process.env.STABLE_MINT) {
    mint = new PublicKey(process.env.STABLE_MINT);
    const info = await getMint(connection, mint);
    if (!info.mintAuthority || !info.mintAuthority.equals(faucet.publicKey))
      fail("El faucet no es la autoridad de ese MINT; no puede acuñar.");
    console.log("Reusando mint existente:", mint.toBase58());
  } else {
    mint = await createMint(
      connection,
      faucet, // payer
      faucet.publicKey, // mint authority
      null, // freeze authority
      DECIMALS
    );
    console.log("Mint creado:", mint.toBase58());
  }

  // 2) ATA del faucet + acuñar el supply.
  const decimals = (await getMint(connection, mint)).decimals;
  const ata = await getOrCreateAssociatedTokenAccount(
    connection,
    faucet,
    mint,
    faucet.publicKey
  );
  const baseUnits = BigInt(Math.round(SUPPLY * 10 ** decimals));
  const sig = await mintTo(
    connection,
    faucet,
    mint,
    ata.address,
    faucet, // mint authority
    baseUnits
  );

  console.log(`Acuñados ${SUPPLY} ${SYMBOL} al faucet. sig:`, sig);

  // 3) Registrar en la web para que salga en el desplegable del faucet.
  await registerInWeb(mint);

  console.log("\nOK ✔  El faucet ya puede repartir", SYMBOL);
  console.log("Mint   :", mint.toBase58());
  console.log("En el faucet de la web, selecciona este token como stablecoin.");
}

main().catch((e) => fail(e.message || e));
