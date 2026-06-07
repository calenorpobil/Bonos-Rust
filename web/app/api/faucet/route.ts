// POST /api/faucet — entrega SOL y (opcional) stablecoin desde la cuenta
// especial del servidor. Incluye un límite anti-abuso por dirección.
import { NextRequest, NextResponse } from "next/server";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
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
const STABLE_AMOUNT = Number(process.env.FAUCET_STABLE_AMOUNT || 10000);
const RATE_LIMIT = Number(process.env.FAUCET_RATE_LIMIT || 3);
const RATE_WINDOW = Number(process.env.FAUCET_RATE_WINDOW || 3600) * 1000;

// Límite simple en memoria (proceso): dirección -> timestamps.
const hits = new Map<string, number[]>();

function rateLimited(address: string): boolean {
  const now = Date.now();
  const list = (hits.get(address) || []).filter((t) => now - t < RATE_WINDOW);
  if (list.length >= RATE_LIMIT) {
    hits.set(address, list);
    return true;
  }
  list.push(now);
  hits.set(address, list);
  return false;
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

    // 1) SOL: airdrop directo (validador local).
    const solSig = await connection.requestAirdrop(
      recipient,
      SOL_AMOUNT * LAMPORTS_PER_SOL
    );
    const bh = await connection.getLatestBlockhash();
    await connection.confirmTransaction({ signature: solSig, ...bh }, "confirmed");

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

    return NextResponse.json({ solSignature: solSig, tokenSignature });
  } catch (e: any) {
    return NextResponse.json(
      { error: e.message || "Error en el faucet" },
      { status: 400 }
    );
  }
}
