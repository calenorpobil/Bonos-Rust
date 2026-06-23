// POST /api/coupons/run  body: { asOf?: ISO }
//
// "Runner" de cupones para el reloj simulado: paga automáticamente, desde la
// tesorería del servidor (la keypair del faucet), todos los cupones que ya
// vencieron a fecha `asOf` y que aún no se han pagado, a TODOS los tenedores de
// cada bono. Es idempotente: cada cupón (índice anual) se paga una sola vez,
// así que se puede llamar en cada avance del reloj sin duplicar pagos.
//
// El último cupón (índice == nº de cupones) incluye además nominal + prima.
// La stablecoin de pago se deduce de las compras registradas del bono.
import { NextRequest, NextResponse } from "next/server";
import { Transaction, PublicKey } from "@solana/web3.js";
import {
  getMint,
  getAssociatedTokenAddressSync,
  getAccount,
  createAssociatedTokenAccountIdempotentInstruction,
  createTransferCheckedInstruction,
} from "@solana/spl-token";
import { tokens, holders, purchases, couponPayments } from "@/lib/mongo";
import {
  getServerConnection,
  getFaucetKeypair,
  sendAndConfirmNoWs,
} from "@/lib/server-solana";
import { couponDates } from "@/lib/bonds";
import type { TokenDoc, CouponBreakdown } from "@/lib/types";

const BATCH = 8; // transferencias por transacción (límite de tamaño)

interface PaidSummary {
  bondMint: string;
  bondName: string;
  couponIndex: number;
  recipients: number;
  totalPaid: number;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const asOf = body.asOf ? new Date(body.asOf) : new Date();
    if (isNaN(asOf.getTime())) throw new Error("asOf inválido");

    const connection = getServerConnection();
    const treasury = getFaucetKeypair(); // tesorería = faucet

    const tcol = await tokens();
    const hcol = await holders();
    const pcol = await purchases();
    const ccol = await couponPayments();

    const bonds = (await tcol
      .find({ kind: "bono" }, { projection: { _id: 0 } })
      .toArray()) as TokenDoc[];

    const paid: PaidSummary[] = [];
    const skipped: { bondMint: string; reason: string }[] = [];

    for (const bond of bonds) {
      if (!bond.fechaVencimiento || !bond.duracionAnios) {
        continue; // sin calendario de cupones
      }
      const dates = couponDates(new Date(bond.fechaVencimiento), bond.duracionAnios);
      const totalCupones = dates.length;
      const dueCount = dates.filter((d) => d <= asOf).length;
      if (dueCount === 0) continue;

      // Cupones ya pagados para este bono (manuales o automáticos): no se
      // vuelven a pagar. La verdad es el índice anual, venga de donde venga.
      const paidDocs = await ccol
        .find({ bondMint: bond.mint }, { projection: { couponIndex: 1, _id: 0 } })
        .toArray();
      const paidSet = new Set<number>(
        paidDocs
          .map((d) => (d as { couponIndex?: number }).couponIndex)
          .filter((i): i is number => typeof i === "number")
      );
      // Índices vencidos (1…dueCount) que aún no se han pagado.
      const dueUnpaid: number[] = [];
      for (let idx = 1; idx <= dueCount; idx++) {
        if (!paidSet.has(idx)) dueUnpaid.push(idx);
      }
      if (dueUnpaid.length === 0) continue; // al día

      // Tenedores actuales con saldo.
      const hs = (await hcol.find({ bondMint: bond.mint }).toArray()).filter(
        (h) => h.quantity > 0
      );
      if (hs.length === 0) {
        skipped.push({ bondMint: bond.mint, reason: "sin tenedores" });
        continue;
      }

      // Stablecoin de pago: la de las compras del bono (la más reciente).
      const lastPurchase = await pcol
        .find({ bondMint: bond.mint })
        .sort({ createdAt: -1 })
        .limit(1)
        .toArray();
      const paymentMintStr = lastPurchase[0]?.paymentMint;
      if (!paymentMintStr) {
        skipped.push({ bondMint: bond.mint, reason: "sin stablecoin de pago" });
        continue;
      }
      const paymentMint = new PublicKey(paymentMintStr);
      const mintInfo = await getMint(connection, paymentMint);
      const decimals = mintInfo.decimals;

      // ATA de la tesorería (origen de los pagos). La calculamos y, si no
      // existe, la creamos con una tx propia (sin WebSocket).
      const fromAta = getAssociatedTokenAddressSync(paymentMint, treasury.publicKey);
      try {
        await getAccount(connection, fromAta);
      } catch {
        const createTx = new Transaction().add(
          createAssociatedTokenAccountIdempotentInstruction(
            treasury.publicKey,
            fromAta,
            treasury.publicKey,
            paymentMint
          )
        );
        await sendAndConfirmNoWs(connection, createTx, [treasury]);
      }

      const nominal = bond.nominal || 0;
      const interes = bond.interes || 0;
      const primaPct = bond.primaReembolso || 0;

      // Pagar los cupones vencidos pendientes.
      for (const idx of dueUnpaid) {
        const isLast = idx === totalCupones;
        const perBondCoupon = (nominal * interes) / 100;
        const perBondExtra = isLast ? nominal + (nominal * primaPct) / 100 : 0;
        const perBond = perBondCoupon + perBondExtra;

        const recipients = hs.map((h) => ({
          owner: new PublicKey(h.owner),
          ownerStr: h.owner,
          bonds: h.quantity,
          amount: perBond * h.quantity,
        }));

        const signatures: string[] = [];
        for (let i = 0; i < recipients.length; i += BATCH) {
          const batch = recipients.slice(i, i + BATCH);
          const tx = new Transaction();
          for (const r of batch) {
            const toAta = getAssociatedTokenAddressSync(paymentMint, r.owner);
            tx.add(
              createAssociatedTokenAccountIdempotentInstruction(
                treasury.publicKey,
                toAta,
                r.owner,
                paymentMint
              ),
              createTransferCheckedInstruction(
                fromAta,
                paymentMint,
                toAta,
                treasury.publicKey,
                BigInt(Math.round(r.amount * 10 ** decimals)),
                decimals
              )
            );
          }
          const sig = await sendAndConfirmNoWs(connection, tx, [treasury]);
          signatures.push(sig);
        }

        const breakdown: CouponBreakdown[] = recipients.map((r) => ({
          owner: r.ownerStr,
          bonds: r.bonds,
          amount: r.amount,
        }));
        const totalPaid = breakdown.reduce((s, b) => s + b.amount, 0);

        await ccol.insertOne({
          bondMint: bond.mint,
          issuer: bond.creator,
          paymentMint: paymentMintStr,
          totalPaid,
          breakdown,
          signatures,
          couponIndex: idx,
          auto: true,
          // Fechamos el pago en la fecha del cupón (no en "hoy" real).
          createdAt: (dates[idx - 1] ?? asOf).toISOString(),
        });

        paid.push({
          bondMint: bond.mint,
          bondName: bond.name,
          couponIndex: idx,
          recipients: recipients.length,
          totalPaid,
        });
      }
    }

    return NextResponse.json({ asOf: asOf.toISOString(), paid, skipped });
  } catch (e: any) {
    return NextResponse.json(
      { error: e.message || "Error ejecutando cupones" },
      { status: 400 }
    );
  }
}
