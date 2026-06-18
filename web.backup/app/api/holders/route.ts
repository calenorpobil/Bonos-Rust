// GET /api/holders[?bondMint=|?owner=] — tenedores registrados.
import { NextRequest, NextResponse } from "next/server";
import { holders } from "@/lib/mongo";

export async function GET(req: NextRequest) {
  try {
    const bondMint = req.nextUrl.searchParams.get("bondMint");
    const owner = req.nextUrl.searchParams.get("owner");
    const filter: Record<string, string> = {};
    if (bondMint) filter.bondMint = bondMint;
    if (owner) filter.owner = owner;
    const col = await holders();
    const docs = await col
      .find(filter, { projection: { _id: 0 } })
      .sort({ quantity: -1 })
      .toArray();
    return NextResponse.json(docs);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
