// GET /api/tokens — lista tokens registrados.
// POST /api/tokens — registra un token (mint) creado en Solana.
// DELETE /api/tokens?mint=... — borra un token y todo lo que cuelga de él.
import { NextRequest, NextResponse } from "next/server";
import { tokens, purchases, holders, couponPayments } from "@/lib/mongo";
import { parsePubkey } from "@/lib/server-solana";
import type { TokenDoc } from "@/lib/types";

export async function GET() {
  try {
    const col = await tokens();
    const docs = await col.find({}, { projection: { _id: 0 } }).sort({ createdAt: -1 }).toArray();
    return NextResponse.json(docs);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as TokenDoc;
    parsePubkey(body.mint, "mint");
    parsePubkey(body.creator, "creator");
    if (body.kind !== "stablecoin" && body.kind !== "bono") {
      throw new Error("kind debe ser 'stablecoin' o 'bono'");
    }
    if (!body.name) throw new Error("name requerido");

    const doc: TokenDoc = { ...body, createdAt: body.createdAt || new Date().toISOString() };
    const col = await tokens();
    await col.updateOne({ mint: doc.mint }, { $set: doc }, { upsert: true });
    return NextResponse.json(doc, { status: 201 });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

// Borra el token y, en cascada, sus compras, holders y pagos de cupón.
// El nombre puede reutilizarse después: la identidad es el mint, no el name.
export async function DELETE(req: NextRequest) {
  try {
    const mint = req.nextUrl.searchParams.get("mint");
    if (!mint) throw new Error("mint requerido (?mint=...)");
    parsePubkey(mint, "mint");

    const tokensCol = await tokens();
    const deleted = await tokensCol.deleteOne({ mint });
    if (deleted.deletedCount === 0) {
      return NextResponse.json({ error: "token no encontrado" }, { status: 404 });
    }

    const [p, h, c] = await Promise.all([
      (await purchases()).deleteMany({ bondMint: mint }),
      (await holders()).deleteMany({ bondMint: mint }),
      (await couponPayments()).deleteMany({ bondMint: mint }),
    ]);

    return NextResponse.json({
      mint,
      deleted: {
        tokens: deleted.deletedCount,
        purchases: p.deletedCount,
        holders: h.deletedCount,
        couponPayments: c.deletedCount,
      },
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
