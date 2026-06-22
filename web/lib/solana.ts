// Helpers SPL Token sobre el wallet adapter (crear mints, acuñar, transferir,
// pagar cupones por lotes) y lecturas de balances/ATAs.
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  SystemProgram,
  TransactionSignature,
} from "@solana/web3.js";
import {
  MINT_SIZE,
  TOKEN_PROGRAM_ID,
  getMinimumBalanceForRentExemptMint,
  createInitializeMint2Instruction,
  createAssociatedTokenAccountInstruction,
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddressSync,
  getAccount,
  TokenAccountNotFoundError,
  TokenInvalidAccountOwnerError,
} from "@solana/spl-token";
import { toBaseUnits, fromBaseUnits } from "./format";
import { createMetadataInstruction } from "./metadata";

/** Wallet del adapter capaz de enviar transacciones (incl. firmantes extra). */
export interface WalletSender {
  publicKey: PublicKey | null;
  sendTransaction: (
    transaction: Transaction,
    connection: Connection,
    options?: { signers?: Keypair[] }
  ) => Promise<TransactionSignature>;
}

async function confirm(
  connection: Connection,
  signature: TransactionSignature
): Promise<TransactionSignature> {
  const bh = await connection.getLatestBlockhash();
  await connection.confirmTransaction({ signature, ...bh }, "confirmed");
  return signature;
}

/** Balance de un token (unidades base) tolerando ATA inexistente. */
export async function getTokenBalance(
  connection: Connection,
  mint: PublicKey,
  owner: PublicKey
): Promise<bigint> {
  const ata = getAssociatedTokenAddressSync(mint, owner, true);
  try {
    return (await getAccount(connection, ata)).amount;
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
 * Crea un nuevo mint (autoridad = wallet conectada), acuña `supply` a la ATA de
 * la wallet y escribe la metadata Metaplex (nombre/símbolo) on-chain en la misma
 * transacción. Devuelve la dirección del mint.
 *
 * Si se pasa `faucetFund`, además crea la ATA del faucet (idempotente) y le
 * acuña `amount` tokens EXTRA en la misma transacción. Esto es lo que permite
 * que el faucet reparta la stablecoin recién creada: sin esto su ATA tendría
 * saldo 0 y `transferChecked` reventaría con el Token error 0x1. Como `payer`
 * es la mint authority, este fondeo no reduce el supply del creador.
 */
export async function createToken(
  connection: Connection,
  wallet: WalletSender,
  decimals: number,
  supply: number,
  meta: { name: string; symbol: string; uri?: string },
  faucetFund?: { owner: PublicKey; amount: number }
): Promise<PublicKey> {
  if (!wallet.publicKey) throw new Error("Wallet no conectada");
  const payer = wallet.publicKey;
  const mintKp = Keypair.generate();
  const lamports = await getMinimumBalanceForRentExemptMint(connection);
  const ata = getAssociatedTokenAddressSync(mintKp.publicKey, payer);

  const tx = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: payer,
      newAccountPubkey: mintKp.publicKey,
      space: MINT_SIZE,
      lamports,
      programId: TOKEN_PROGRAM_ID,
    }),
    createInitializeMint2Instruction(mintKp.publicKey, decimals, payer, null),
    createAssociatedTokenAccountInstruction(payer, ata, payer, mintKp.publicKey),
    createMintToInstruction(
      mintKp.publicKey,
      ata,
      payer,
      toBaseUnits(supply, decimals)
    ),
    // El nombre/símbolo quedan on-chain; el creador (mint authority) lo firma.
    createMetadataInstruction({
      mint: mintKp.publicKey,
      mintAuthority: payer,
      payer,
      name: meta.name,
      symbol: meta.symbol,
      uri: meta.uri,
    })
  );

  // Fondeo opcional del faucet: ATA del faucet + acuñación extra a su nombre.
  if (faucetFund && faucetFund.amount > 0) {
    const faucetAta = getAssociatedTokenAddressSync(
      mintKp.publicKey,
      faucetFund.owner
    );
    tx.add(
      createAssociatedTokenAccountIdempotentInstruction(
        payer,
        faucetAta,
        faucetFund.owner,
        mintKp.publicKey
      ),
      createMintToInstruction(
        mintKp.publicKey,
        faucetAta,
        payer,
        toBaseUnits(faucetFund.amount, decimals)
      )
    );
  }

  const sig = await wallet.sendTransaction(tx, connection, { signers: [mintKp] });
  await confirm(connection, sig);
  return mintKp.publicKey;
}

/** Transfiere `amount` (legible) de `mint` desde la wallet a `toOwner`. */
export async function transferTokens(
  connection: Connection,
  wallet: WalletSender,
  mint: PublicKey,
  toOwner: PublicKey,
  amount: number,
  decimals: number
): Promise<TransactionSignature> {
  if (!wallet.publicKey) throw new Error("Wallet no conectada");
  const from = wallet.publicKey;
  const fromAta = getAssociatedTokenAddressSync(mint, from);
  const toAta = getAssociatedTokenAddressSync(mint, toOwner);

  const tx = new Transaction();
  // Crear la ATA destino si no existe.
  try {
    await getAccount(connection, toAta);
  } catch {
    tx.add(createAssociatedTokenAccountInstruction(from, toAta, toOwner, mint));
  }
  tx.add(
    createTransferCheckedInstruction(
      fromAta,
      mint,
      toAta,
      from,
      toBaseUnits(amount, decimals),
      decimals
    )
  );

  const sig = await wallet.sendTransaction(tx, connection);
  return confirm(connection, sig);
}

export interface CouponRecipient {
  owner: PublicKey;
  amount: number; // cantidad legible de stablecoin
}

/**
 * Paga cupones a varios tenedores desde la wallet (emisor). Agrupa por lotes
 * (`batchSize`) para respetar el límite de tamaño de transacción.
 * Devuelve las firmas de cada lote.
 */
export async function payCoupons(
  connection: Connection,
  wallet: WalletSender,
  paymentMint: PublicKey,
  decimals: number,
  recipients: CouponRecipient[],
  batchSize = 8
): Promise<TransactionSignature[]> {
  if (!wallet.publicKey) throw new Error("Wallet no conectada");
  const from = wallet.publicKey;
  const fromAta = getAssociatedTokenAddressSync(paymentMint, from);
  const signatures: TransactionSignature[] = [];

  for (let i = 0; i < recipients.length; i += batchSize) {
    const batch = recipients.slice(i, i + batchSize);
    const tx = new Transaction();
    for (const r of batch) {
      const toAta = getAssociatedTokenAddressSync(paymentMint, r.owner);
      try {
        await getAccount(connection, toAta);
      } catch {
        tx.add(
          createAssociatedTokenAccountInstruction(from, toAta, r.owner, paymentMint)
        );
      }
      tx.add(
        createTransferCheckedInstruction(
          fromAta,
          paymentMint,
          toAta,
          from,
          toBaseUnits(r.amount, decimals),
          decimals
        )
      );
    }
    const sig = await wallet.sendTransaction(tx, connection);
    await confirm(connection, sig);
    signatures.push(sig);
  }
  return signatures;
}

/** Saldo legible de un token concreto para un owner. */
export interface OwnedTokenBalance {
  mint: string;
  name: string;
  symbol: string;
  decimals: number;
  amount: number; // cantidad legible
}

/**
 * Lee en paralelo el saldo (legible) de la wallet para una lista de tokens.
 * Tolera ATAs inexistentes (saldo 0). Útil para mostrar todas las stablecoins
 * que posee la cuenta conectada.
 */
export async function getTokenBalances(
  connection: Connection,
  owner: PublicKey,
  tokens: { mint: string; name: string; symbol?: string; decimals: number }[]
): Promise<OwnedTokenBalance[]> {
  return Promise.all(
    tokens.map(async (t) => {
      const raw = await getTokenBalance(connection, new PublicKey(t.mint), owner);
      return {
        mint: t.mint,
        name: t.name,
        symbol: t.symbol || t.name,
        decimals: t.decimals,
        amount: fromBaseUnits(raw, t.decimals),
      };
    })
  );
}

/** Balance de SOL en SOL (no lamports). */
export async function getSolBalance(
  connection: Connection,
  owner: PublicKey
): Promise<number> {
  const lamports = await connection.getBalance(owner);
  return lamports / 1e9;
}
