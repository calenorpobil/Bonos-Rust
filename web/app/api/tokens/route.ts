// GET /api/tokens — lista tokens registrados.
// POST /api/tokens — registra un token (mint) creado en Solana.
import { NextRequest, NextResponse } from "next/server";
import { tokens } from "@/lib/mongo";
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
