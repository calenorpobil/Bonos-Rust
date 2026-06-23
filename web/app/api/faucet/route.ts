// POST /api/faucet — entrega SOL y (opcional) stablecoin desde la cuenta
// especial del servidor. Incluye un límite anti-abuso por dirección.
import { NextRequest, NextResponse } from "next/server";
import {
  LAMPORTS_PER_SOL,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import {
  getAssociatedTokenAddress,
  getAccount,
  getMint,
  createAssociatedTokenAccountInstruction,
  createTransferCheckedInstruction,
  TokenAccountNotFoundError,
} from "@solana/spl-token";
import {
  getServerConnection,
  getFaucetKeypair,
  parsePubkey,
  sendAndConfirmNoWs,
  confirmSignatureNoWs,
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
    // Toda confirmación es por sondeo HTTP (sin WebSocket): en este entorno el
    // `signatureSubscribe` revienta (RPC sin WS y `bufferutil` roto en `ws`).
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
      solSig = await sendAndConfirmNoWs(connection, tx, [faucet]);
    } else {
      solSig = await connection.requestAirdrop(recipient, lamports);
      await confirmSignatureNoWs(connection, solSig);
    }

    // 2) Stablecoin (opcional): transferencia desde la ATA del faucet. Se
    // construyen las instrucciones a mano (crear ATA destino si falta +
    // transferChecked) para confirmar por HTTP, evitando los helpers de
    // spl-token que confirman vía WebSocket.
    let tokenSignature: string | undefined;
    if (body.paymentMint) {
      const mint = parsePubkey(body.paymentMint, "paymentMint");
      const faucet = getFaucetKeypair();
      const mintInfo = await getMint(connection, mint);
      const fromAta = await getAssociatedTokenAddress(mint, faucet.publicKey);
      const toAta = await getAssociatedTokenAddress(mint, recipient);

      const tx = new Transaction();
      // Crea la ATA del destinatario solo si aún no existe.
      try {
        await getAccount(connection, toAta);
      } catch (err) {
        if (err instanceof TokenAccountNotFoundError) {
          tx.add(
            createAssociatedTokenAccountInstruction(
              faucet.publicKey, // payer
              toAta,
              recipient,
              mint
            )
          );
        } else {
          throw err;
        }
      }
      tx.add(
        createTransferCheckedInstruction(
          fromAta,
          mint,
          toAta,
          faucet.publicKey,
          BigInt(Math.round(STABLE_AMOUNT * 10 ** mintInfo.decimals)),
          mintInfo.decimals
        )
      );
      tokenSignature = await sendAndConfirmNoWs(connection, tx, [faucet]);
    }

    // Solo ahora, con la entrega confirmada, consumimos cupo de la ventana.
    recordHit(addr);

    return NextResponse.json({ solSignature: solSig, tokenSignature });
  } catch (e: any) {
    return NextResponse.json(
      { error: e.message || "Error en el faucet" },
      { status: 400 }
    );
  }
}
