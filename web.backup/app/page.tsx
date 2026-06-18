"use client";

import Link from "next/link";
import { Card } from "@/components/ui";
import { PROGRAM_ID_STR, RPC_URL } from "@/lib/constants";
import { shortAddr } from "@/lib/format";

const STEPS = [
  { href: "/faucet", title: "1 · Faucet", desc: "Consigue SOL y stablecoins de prueba." },
  { href: "/tokens", title: "2 · Crear tokens", desc: "Emite una stablecoin y un bono de deuda." },
  { href: "/marketplace", title: "3 · Marketplace", desc: "Lista bonos en escrow y cómpralos de forma atómica." },
  { href: "/cupones", title: "4 · Cupones", desc: "El emisor paga cupones a los tenedores." },
  { href: "/mis-bonos", title: "5 · Mis bonos", desc: "Historial, balances y direcciones." },
];

export default function Home() {
  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <h1 className="text-3xl font-bold">Bonos de deuda tokenizados sobre Solana</h1>
        <p className="max-w-2xl text-slate-600">
          Emite, lista, compra y gestiona bonos comprados con stablecoins. La compra es{" "}
          <strong>atómica</strong> gracias a un programa Anchor con escrow vía PDA: el pago y la
          entrega ocurren en una única transacción o se revierten en bloque.
        </p>
      </section>

      <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {STEPS.map((s) => (
          <Link key={s.href} href={s.href}>
            <Card className="h-full transition hover:border-brand hover:shadow-md">
              <h2 className="font-semibold text-brand">{s.title}</h2>
              <p className="mt-1 text-sm text-slate-600">{s.desc}</p>
            </Card>
          </Link>
        ))}
      </section>

      <section>
        <Card className="space-y-2 text-sm">
          <h3 className="font-semibold">Configuración</h3>
          <div className="flex justify-between">
            <span className="text-slate-500">RPC</span>
            <code>{RPC_URL}</code>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-500">Program ID</span>
            <code title={PROGRAM_ID_STR}>{shortAddr(PROGRAM_ID_STR, 8)}</code>
          </div>
        </Card>
      </section>
    </div>
  );
}
