import {
  Connection,
  Keypair,
  PublicKey,
  LAMPORTS_PER_SOL,
} from "@solana/web3.js";
import {
  getOrCreateAssociatedTokenAccount,
  getAssociatedTokenAddressSync,
  getAccount,
  transferChecked,
  Account,
  TokenAccountNotFoundError,
  TokenInvalidAccountOwnerError,
} from "@solana/spl-token";
import * as fs from "fs";
import * as path from "path";

// ---------------------------------------------------------------------------
// Constantes del sistema
// ---------------------------------------------------------------------------
export const RPC_URL = "http://127.0.0.1:8899";

export const ACTORS = [
  "emisorEuroCC",
  "emisorBonoDeuda",
  "adquirente1",
  "adquirente2",
] as const;
export type Actor = (typeof ACTORS)[number];

// Parámetros de negocio (ver README (4).md)
export const EUROCC = { name: "EuroCC", decimals: 2, supply: 1_000_000_000 }; // 1.000.000.000,00
export const BONO = { name: "BonoDeuda", decimals: 0, supply: 10_000 };       // 10.000

export const EUROCC_INICIAL_ADQUIRENTE = 1_000_000; // EuroCC repartidos a cada adquirente
export const PRECIO_BONO_EUROCC = 1_000;            // precio de compra de 1 bono (= nominal)
export const NOMINAL = 1_000;                       // valor facial del bono
export const CUPON_RATE = 0.04;                     // 4 % anual

const ROOT = path.join(__dirname, "..");
const WALLETS_DIR = path.join(ROOT, "wallets");
const TOKEN_INFO_PATH = path.join(ROOT, "token-info.json");

// ---------------------------------------------------------------------------
// Conexión
// ---------------------------------------------------------------------------
export function getConnection(): Connection {
  return new Connection(RPC_URL, "confirmed");
}

// ---------------------------------------------------------------------------
// Wallets
// ---------------------------------------------------------------------------
export function loadOrCreateWallet(name: string): Keypair {
  if (!fs.existsSync(WALLETS_DIR)) {
    fs.mkdirSync(WALLETS_DIR, { recursive: true });
  }
  const file = path.join(WALLETS_DIR, `${name}.json`);
  if (fs.existsSync(file)) {
    return loadWallet(name);
  }
  const kp = Keypair.generate();
  fs.writeFileSync(file, JSON.stringify(Array.from(kp.secretKey)));
  return kp;
}

export function loadWallet(name: string): Keypair {
  const file = path.join(WALLETS_DIR, `${name}.json`);
  if (!fs.existsSync(file)) {
    throw new Error(
      `Wallet '${name}' no encontrada en ${file}. Ejecuta 'npm run dev' primero.`
    );
  }
  const secret = JSON.parse(fs.readFileSync(file, "utf-8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(secret));
}

// ---------------------------------------------------------------------------
// token-info.json
// ---------------------------------------------------------------------------
export interface TokenInfo {
  wallets: Record<string, string>;
  tokens: {
    EuroCC: { mint: string; decimals: number };
    BonoDeuda: { mint: string; decimals: number };
  };
}

export function saveTokenInfo(data: TokenInfo): void {
  fs.writeFileSync(TOKEN_INFO_PATH, JSON.stringify(data, null, 2));
}

export function loadTokenInfo(): TokenInfo {
  if (!fs.existsSync(TOKEN_INFO_PATH)) {
    throw new Error(`token-info.json no existe. Ejecuta 'npm run dev' primero.`);
  }
  return JSON.parse(fs.readFileSync(TOKEN_INFO_PATH, "utf-8")) as TokenInfo;
}

// ---------------------------------------------------------------------------
// Conversión de unidades
// ---------------------------------------------------------------------------
/** Convierte una cantidad legible (p.ej. 1000.50) a unidades base (bigint). */
export function toBaseUnits(amount: number, decimals: number): bigint {
  return BigInt(Math.round(amount * 10 ** decimals));
}

/** Convierte unidades base (bigint) a un número legible. */
export function fromBaseUnits(amount: bigint, decimals: number): number {
  return Number(amount) / 10 ** decimals;
}

// ---------------------------------------------------------------------------
// Cuentas asociadas (ATA) y transferencias
// ---------------------------------------------------------------------------
export async function getOrCreateATA(
  connection: Connection,
  payer: Keypair,
  mint: PublicKey,
  owner: PublicKey
): Promise<Account> {
  return getOrCreateAssociatedTokenAccount(connection, payer, mint, owner);
}

/** Lee el balance de un token (en unidades base) gestionando ATA inexistente. */
export async function getTokenBalance(
  connection: Connection,
  mint: PublicKey,
  owner: PublicKey
): Promise<bigint> {
  const ata = getAssociatedTokenAddressSync(mint, owner);
  try {
    const account = await getAccount(connection, ata);
    return account.amount;
  } catch (e) {
    if (
      e instanceof TokenAccountNotFoundError ||
      e instanceof TokenInvalidAccountOwnerError
    ) {
      return 0n;
    }
    throw e;
  }
}

/**
 * Transfiere `amount` (cantidad legible) del token `mint` desde `from`
 * hacia el owner `toOwner`. Resuelve/crea las ATAs y usa transferChecked.
 */
export async function transferTokens(
  connection: Connection,
  payer: Keypair,
  mint: PublicKey,
  from: Keypair,
  toOwner: PublicKey,
  amount: number,
  decimals: number
): Promise<string> {
  const fromATA = await getOrCreateAssociatedTokenAccount(
    connection,
    payer,
    mint,
    from.publicKey
  );
  const toATA = await getOrCreateAssociatedTokenAccount(
    connection,
    payer,
    mint,
    toOwner
  );
  return transferChecked(
    connection,
    payer,
    fromATA.address,
    mint,
    toATA.address,
    from,
    toBaseUnits(amount, decimals),
    decimals
  );
}

// ---------------------------------------------------------------------------
// Airdrop de SOL
// ---------------------------------------------------------------------------
export async function airdropSol(
  connection: Connection,
  pubkey: PublicKey,
  sol: number
): Promise<void> {
  const sig = await connection.requestAirdrop(pubkey, sol * LAMPORTS_PER_SOL);
  const latest = await connection.getLatestBlockhash();
  await connection.confirmTransaction(
    { signature: sig, ...latest },
    "confirmed"
  );
}

/** Formatea un número con separador de miles y N decimales (estilo es-ES). */
export function fmt(value: number, decimals: number): string {
  return value.toLocaleString("es-ES", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}
