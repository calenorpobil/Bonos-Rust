// Helpers de Solana/Anchor para el MCP server (reutiliza el IDL del Paso 6).
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  VersionedTransaction,
} from "@solana/web3.js";
import anchorPkg, {
  AnchorProvider,
  Program,
  Idl,
  Wallet,
} from "@coral-xyz/anchor";
// `BN` no se expone como named export del CJS de anchor bajo ESM; se toma del
// import por defecto (module.exports) para evitar "does not provide an export named 'BN'".
const { BN } = anchorPkg;
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
  getAccount,
  TokenAccountNotFoundError,
  TokenInvalidAccountOwnerError,
} from "@solana/spl-token";
import idlJson from "./idl/bon_program.json" with { type: "json" };

export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || "http://127.0.0.1:8899";
export const LISTING_SEED = "listing";
export const BON_IDL = idlJson as unknown as Idl;
export const PROGRAM_ID = new PublicKey((idlJson as { address: string }).address);

export function getConnection(): Connection {
  return new Connection(RPC_URL, "confirmed");
}

/** Carga la Keypair del operador del MCP desde MCP_SECRET_KEY (array JSON). */
export function getOperatorKeypair(): Keypair {
  const raw = process.env.MCP_SECRET_KEY;
  if (!raw) throw new Error("MCP_SECRET_KEY no configurada (array JSON de bytes)");
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(raw)));
}

/** Wallet de Anchor a partir de una Keypair (firma en el servidor). */
export class NodeWallet implements Wallet {
  constructor(readonly payer: Keypair) {}
  get publicKey(): PublicKey {
    return this.payer.publicKey;
  }
  async signTransaction<T extends Transaction | VersionedTransaction>(tx: T): Promise<T> {
    if (tx instanceof VersionedTransaction) tx.sign([this.payer]);
    else tx.partialSign(this.payer);
    return tx;
  }
  async signAllTransactions<T extends Transaction | VersionedTransaction>(txs: T[]): Promise<T[]> {
    return Promise.all(txs.map((t) => this.signTransaction(t)));
  }
}

export function getProgram(connection: Connection, wallet: Wallet): Program<Idl> {
  const provider = new AnchorProvider(connection, wallet, { commitment: "confirmed" });
  return new Program(BON_IDL, provider);
}

export function deriveListingPda(issuer: PublicKey, bondMint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(LISTING_SEED), issuer.toBuffer(), bondMint.toBuffer()],
    PROGRAM_ID
  )[0];
}

export function getEscrow(bondMint: PublicKey, listing: PublicKey): PublicKey {
  return getAssociatedTokenAddressSync(bondMint, listing, true);
}

/** Balance de un token (unidades base) tolerando ATA inexistente. */
export async function tokenBalance(
  connection: Connection,
  mint: PublicKey,
  owner: PublicKey
): Promise<bigint> {
  const ata = getAssociatedTokenAddressSync(mint, owner, true);
  try {
    return (await getAccount(connection, ata)).amount;
  } catch (e) {
    if (e instanceof TokenAccountNotFoundError || e instanceof TokenInvalidAccountOwnerError) {
      return 0n;
    }
    throw e;
  }
}

export function parsePubkey(value: string, field = "address"): PublicKey {
  try {
    return new PublicKey(value);
  } catch {
    throw new Error(`Dirección '${field}' inválida: ${value}`);
  }
}

export { BN, PublicKey, TOKEN_PROGRAM_ID, ASSOCIATED_TOKEN_PROGRAM_ID, getAssociatedTokenAddressSync };
