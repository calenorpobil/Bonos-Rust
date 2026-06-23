// Helpers de Solana solo-servidor (faucet). Cargan la clave del faucet desde
// la variable de entorno y operan con el SDK clásico usando un Keypair.
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  Signer,
  TransactionSignature,
} from "@solana/web3.js";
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

/**
 * Confirma una firma ya enviada SIN usar WebSocket, sondeando
 * `getSignatureStatuses` (solo HTTP). Lanza si falla o expira el timeout.
 */
export async function confirmSignatureNoWs(
  connection: Connection,
  sig: TransactionSignature,
  { timeoutMs = 60_000, pollMs = 1_500 }: { timeoutMs?: number; pollMs?: number } = {}
): Promise<TransactionSignature> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { value } = await connection.getSignatureStatuses([sig]);
    const st = value[0];
    if (st?.err) {
      throw new Error(`Transacción ${sig} falló: ${JSON.stringify(st.err)}`);
    }
    if (st && (st.confirmationStatus === "confirmed" || st.confirmationStatus === "finalized")) {
      return sig;
    }
    if (Date.now() > deadline) {
      throw new Error(`Timeout confirmando ${sig}`);
    }
    await new Promise((r) => setTimeout(r, pollMs));
  }
}

/**
 * Firma, envía y confirma una transacción SIN usar WebSocket.
 *
 * `sendAndConfirmTransaction` confirma vía `signatureSubscribe` (WebSocket), que
 * en este entorno falla (RPC Alchemy sin WS y `bufferutil` roto en `ws`). Aquí
 * confirmamos por sondeo de `getSignatureStatuses`, que solo usa HTTP.
 */
export async function sendAndConfirmNoWs(
  connection: Connection,
  tx: Transaction,
  signers: Signer[],
  opts: { timeoutMs?: number; pollMs?: number } = {}
): Promise<TransactionSignature> {
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
  tx.recentBlockhash = blockhash;
  tx.lastValidBlockHeight = lastValidBlockHeight;
  tx.feePayer = signers[0].publicKey;
  tx.sign(...signers);

  const sig = await connection.sendRawTransaction(tx.serialize(), {
    preflightCommitment: "confirmed",
  });

  return confirmSignatureNoWs(connection, sig, opts);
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
