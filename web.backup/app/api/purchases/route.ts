// GET /api/purchases[?buyer=|?bondMint=] — historial de compras.
// POST /api/purchases — registra una compra y actualiza el holder.
import { NextRequest, NextResponse } from "next/server";
import { purchases, holders } from "@/lib/mongo";
import { parsePubkey } from "@/lib/server-solana";
import type { PurchaseDoc } from "@/lib/types";

export async function GET(req: NextRequest) {
  try {
    const buyer = req.nextUrl.searchParams.get("buyer");
    const bondMint = req.nextUrl.searchParams.get("bondMint");
    const filter: Record<string, string> = {};
    if (buyer) filter.buyer = buyer;
    if (bondMint) filter.bondMint = bondMint;
    const col = await purchases();
    const docs = await col.find(filter, { projection: { _id: 0 } }).sort({ createdAt: -1 }).toArray();
    return NextResponse.json(docs);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as PurchaseDoc;
    parsePubkey(body.buyer, "buyer");
    parsePubkey(body.issuer, "issuer");
    parsePubkey(body.bondMint, "bondMint");
    parsePubkey(body.paymentMint, "paymentMint");
    if (!body.signature) throw new Error("signature requerida");
    if (!(body.quantity > 0)) throw new Error("quantity inválida");

    const doc: PurchaseDoc = { ...body, createdAt: body.createdAt || new Date().toISOString() };
    const pcol = await purchases();
    await pcol.insertOne(doc);

    // Actualizar el holder (saldo agregado indicativo).
    const hcol = await holders();
    const existing = await hcol.findOne({ bondMint: doc.bondMint, owner: doc.buyer });
    const prevQty = existing?.quantity || 0;
    const prevAvg = existing?.avgPrice || 0;
    const newQty = prevQty + doc.quantity;
    const newAvg =
      newQty > 0 ? (prevAvg * prevQty + doc.pricePerBond * doc.quantity) / newQty : 0;
    await hcol.updateOne(
      { bondMint: doc.bondMint, owner: doc.buyer },
      { $set: { quantity: newQty, avgPrice: newAvg, updatedAt: new Date().toISOString() } },
      { upsert: true }
    );

    return NextResponse.json(doc, { status: 201 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
