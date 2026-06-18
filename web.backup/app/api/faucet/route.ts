// POST /api/faucet — entrega SOL y (opcional) stablecoin desde la cuenta
// especial del servidor. Incluye un límite anti-abuso por dirección.
import { NextRequest, NextResponse } from "next/server";
import {
  LAMPORTS_PER_SOL,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
  SendTransactionError,
} from "@solana/web3.js";
import {
  getOrCreateAssociatedTokenAccount,
  transferChecked,
  getMint,
} from "@solana/spl-token";
import {
  getServerConnection,
  getFaucetKeypair,
  parsePubkey,
} from "@/lib/server-solana";

const SOL_AMOUNT = Number(process.env.FAUCET_SOL_AMOUNT || 2);
// "airdrop" (localnet, ilimitado) o "transfer" (devnet: envía SOL desde la
// cuenta del faucet, que debes fondear una vez). En devnet requestAirdrop
// está muy limitado y falla con 429.
const SOL_SOURCE = (process.env.FAUCET_SOL_SOURCE || "airdrop").toLowerCase();
const STABLE_AMOUNT = Number(process.env.FAUCET_STABLE_AMOUNT || 10000);
const RATE_LIMIT = Number(process.env.FAUCET_RATE_LIMIT || 3);
const RATE_WINDOW = Number(process.env.FAUCET_RATE_WINDOW || 3600) * 1000;

// Límite simple en memoria (proceso): dirección -> timestamps de entregas
// completadas. Solo se registran peticiones exitosas, de modo que los
// intentos fallidos no consumen el cupo de la ventana temporal.
const hits = new Map<string, number[]>();

function rateLimited(address: string): boolean {
  const now = Date.now();
  const list = (hits.get(address) || []).filter((t) => now - t < RATE_WINDOW);
  hits.set(address, list);
  return list.length >= RATE_LIMIT;
}

function recordHit(address: string): void {
  const now = Date.now();
  const list = (hits.get(address) || []).filter((t) => now - t < RATE_WINDOW);
  list.push(now);
  hits.set(address, list);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const recipient = parsePubkey(body.address, "address");
    const addr = recipient.toBase58();

    if (rateLimited(addr)) {
      return NextResponse.json(
        { error: "Límite del faucet alcanzado. Inténtalo más tarde." },
        { status: 429 }
      );
    }

    const connection = getServerConnection();
    const lamports = Math.round(SOL_AMOUNT * LAMPORTS_PER_SOL);

    // 1) SOL: airdrop directo (localnet) o transferencia desde el faucet (devnet).
    let solSig: string;
    if (SOL_SOURCE === "transfer") {
      const faucet = getFaucetKeypair();
      const tx = new Transaction().add(
        SystemProgram.transfer({
          fromPubkey: faucet.publicKey,
          toPubkey: recipient,
          lamports,
        })
      );
      solSig = await sendAndConfirmTransaction(connection, tx, [faucet]);
    } else {
      solSig = await connection.requestAirdrop(recipient, lamports);
      const bh = await connection.getLatestBlockhash();
      await connection.confirmTransaction(
        { signature: solSig, ...bh },
        "confirmed"
      );
    }

    // 2) Stablecoin (opcional): transferencia desde la ATA del faucet.
    let tokenSignature: string | undefined;
    if (body.paymentMint) {
      const mint = parsePubkey(body.paymentMint, "paymentMint");
      const faucet = getFaucetKeypair();
      const mintInfo = await getMint(connection, mint);
      const fromAta = await getOrCreateAssociatedTokenAccount(
        connection,
        faucet,
        mint,
        faucet.publicKey
      );
      const toAta = await getOrCreateAssociatedTokenAccount(
        connection,
        faucet,
        mint,
        recipient
      );
      const needed = BigInt(Math.round(STABLE_AMOUNT * 10 ** mintInfo.decimals));
      if (fromAta.amount < needed) {
        throw new Error(
          `El faucet no tiene saldo suficiente del stablecoin ${mint.toBase58()} ` +
            `(tiene ${fromAta.amount}, necesita ${needed} unidades base). ` +
            `Acúñalo con: node scripts/fund-faucet.mjs`
        );
      }
      tokenSignature = await transferChecked(
        connection,
        faucet,
        fromAta.address,
        mint,
        toAta.address,
        faucet,
        BigInt(Math.round(STABLE_AMOUNT * 10 ** mintInfo.decimals)),
        mintInfo.decimals
      );
    }

    // Solo ahora, con la entrega confirmada, consumimos cupo de la ventana.
    recordHit(addr);

    return NextResponse.json({ solSignature: solSig, tokenSignature });
  } catch (e: any) {
    // Si es un fallo de envío/simulación on-chain, los logs del runtime dan
    // el detalle real (p. ej. "insufficient funds"). El mensaje por defecto
    // de SendTransactionError es genérico, así que extraemos los logs.
    if (e instanceof SendTransactionError) {
      const logs = await e.getLogs(getServerConnection()).catch(() => null);
      if (logs) console.error("Faucet SendTransactionError logs:", logs);
      return NextResponse.json(
        { error: e.message, logs: logs ?? undefined },
        { status: 400 }
      );
    }
    console.error("Faucet error:", e);
    return NextResponse.json(
      { error: e.message || "Error en el faucet" },
      { status: 400 }
    );
  }
}
