// Helpers de Solana solo-servidor (faucet). Cargan la clave del faucet desde
// la variable de entorno y operan con el SDK clásico usando un Keypair.
import { Connection, Keypair, PublicKey } from "@solana/web3.js";
import { RPC_URL } from "./constants";

export function getServerConnection(): Connection {
  return new Connection(process.env.SERVER_RPC_URL || RPC_URL, "confirmed");
}

/** Carga la Keypair del faucet desde FAUCET_SECRET_KEY (array JSON de bytes). */
export function getFaucetKeypair(): Keypair {
  const raw = process.env.FAUCET_SECRET_KEY;
  if (!raw) throw new Error("FAUCET_SECRET_KEY no configurada");
  let secret: number[];
  try {
    secret = JSON.parse(raw);
  } catch {
    throw new Error("FAUCET_SECRET_KEY debe ser un array JSON de bytes");
  }
  return Keypair.fromSecretKey(Uint8Array.from(secret));
}

/** Valida y parsea una dirección base58. Lanza si es inválida. */
export function parsePubkey(value: unknown, field = "address"): PublicKey {
  if (typeof value !== "string" || value.length < 32) {
    throw new Error(`Campo '${field}' inválido`);
  }
  try {
    return new PublicKey(value);
  } catch {
    throw new Error(`Dirección '${field}' inválida`);
  }
}
