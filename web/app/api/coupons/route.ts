// GET /api/coupons[?bondMint=] — pagos de cupones (con desglose por tenedor).
// POST /api/coupons — registra un evento de pago de cupones.
import { NextRequest, NextResponse } from "next/server";
import { couponPayments, tokens } from "@/lib/mongo";
import { parsePubkey } from "@/lib/server-solana";
import type { CouponPaymentDoc } from "@/lib/types";

export async function GET(req: NextRequest) {
  try {
    const bondMint = req.nextUrl.searchParams.get("bondMint");
    const filter: Record<string, string> = {};
    if (bondMint) filter.bondMint = bondMint;
    const col = await couponPayments();
    const docs = await col
      .find(filter, { projection: { _id: 0 } })
      .sort({ createdAt: -1 })
      .toArray();
    return NextResponse.json(docs);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as CouponPaymentDoc;
    parsePubkey(body.bondMint, "bondMint");
    parsePubkey(body.issuer, "issuer");
    parsePubkey(body.paymentMint, "paymentMint");
    if (!Array.isArray(body.breakdown)) throw new Error("breakdown requerido");
    if (!Array.isArray(body.signatures) || body.signatures.length === 0) {
      throw new Error("signatures requeridas");
    }

    // El pago de cupones lo hace el emisor del bono. Verificamos que quien
    // registra el pago sea realmente el creador del bono (defensa de servidor
    // por si se cambia de wallet o se llama a la API directamente).
    const bondDoc = await (await tokens()).findOne({ mint: body.bondMint });
    if (!bondDoc) throw new Error("Bono no encontrado");
    if (bondDoc.creator !== body.issuer) {
      throw new Error("Solo el emisor del bono puede pagar sus cupones");
    }

    const col = await couponPayments();

    // Control de idempotencia: un mismo cupón (bono + índice anual) no puede
    // pagarse dos veces, ni por el emisor (manual) ni por el runner (auto).
    if (typeof body.couponIndex === "number") {
      const existing = await col.findOne({
        bondMint: body.bondMint,
        couponIndex: body.couponIndex,
      });
      if (existing) {
        throw new Error(`El cupón #${body.couponIndex} de este bono ya está pagado`);
      }
    }

    const doc: CouponPaymentDoc = {
      ...body,
      createdAt: body.createdAt || new Date().toISOString(),
    };
    await col.insertOne(doc);
    return NextResponse.json(doc, { status: 201 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
