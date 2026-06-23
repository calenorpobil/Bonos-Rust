"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { Card, Stat, Badge } from "@/components/ui";
import { getTokenBalance } from "@/lib/solana";
import { listTokens, listPurchases, listHolders, listCoupons } from "@/lib/api";
import { fmt, fromBaseUnits, shortAddr } from "@/lib/format";
import { couponStatus } from "@/lib/bonds";
import { useSimulatedNow } from "@/lib/clock";
import type { TokenDoc, PurchaseDoc, HolderDoc, CouponPaymentDoc } from "@/lib/types";

export default function MisBonosPage() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const me = publicKey?.toBase58();
  const now = useSimulatedNow();

  const [tokens, setTokens] = useState<TokenDoc[]>([]);
  const [purchases, setPurchases] = useState<PurchaseDoc[]>([]);
  const [holders, setHolders] = useState<HolderDoc[]>([]);
  const [coupons, setCoupons] = useState<CouponPaymentDoc[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});

  const tokenByMint = useMemo(() => {
    const m = new Map<string, TokenDoc>();
    tokens.forEach((t) => m.set(t.mint, t));
    return m;
  }, [tokens]);

  // Índices de cupón ya pagados por cada bono (verdad para "pendientes").
  const paidByBond = useMemo(() => {
    const m = new Map<string, Set<number>>();
    for (const c of coupons) {
      if (typeof c.couponIndex !== "number") continue;
      if (!m.has(c.bondMint)) m.set(c.bondMint, new Set());
      m.get(c.bondMint)!.add(c.couponIndex);
    }
    return m;
  }, [coupons]);

  const load = useCallback(async () => {
    if (!me) return;
    const [tk, pu, ho, allCoupons] = await Promise.all([
      listTokens(),
      listPurchases(me),
      listHolders(undefined),
      listCoupons(),
    ]);
    setTokens(tk);
    setPurchases(pu);
    setHolders(ho.filter((h) => h.owner === me && h.quantity > 0));
    // Cupones recibidos (aparezco en el desglose) o pagados (soy emisor).
    setCoupons(
      allCoupons.filter(
        (c) => c.issuer === me || c.breakdown.some((b) => b.owner === me)
      )
    );

    // Balances por stablecoin.
    const stables = tk.filter((t) => t.kind === "stablecoin");
    const entries: Record<string, number> = {};
    for (const s of stables) {
      const bal = await getTokenBalance(connection, new PublicKey(s.mint), publicKey!);
      entries[s.mint] = fromBaseUnits(bal, s.decimals);
    }
    setBalances(entries);
  }, [me, connection, publicKey]);

  useEffect(() => {
    load();
  }, [load]);

  // Tras pagar cupones (reloj simulado), refrescar saldos y cupones recibidos.
  useEffect(() => {
    const onPaid = () => load();
    window.addEventListener("coupons-paid", onPaid);
    return () => window.removeEventListener("coupons-paid", onPaid);
  }, [load]);

  if (!me) {
    return <p className="text-slate-600">Conecta tu wallet para ver tu historial.</p>;
  }

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold">Mis bonos e historial</h1>

      {/* Balances por stablecoin */}
      <Card className="space-y-3">
        <h2 className="font-semibold">Balances de stablecoin</h2>
        <div className="grid gap-2 sm:grid-cols-3">
          {Object.entries(balances).map(([mint, bal]) => (
            <Stat
              key={mint}
              label={tokenByMint.get(mint)?.name || shortAddr(mint)}
              value={fmt(bal)}
            />
          ))}
          {Object.keys(balances).length === 0 && (
            <p className="text-sm text-slate-500">Sin stablecoins.</p>
          )}
        </div>
      </Card>

      {/* Bonos en posesión */}
      <Card className="space-y-3">
        <h2 className="font-semibold">Bonos en posesión</h2>
        {holders.length === 0 && <p className="text-sm text-slate-500">No posees bonos.</p>}
        <div className="divide-y text-sm">
          {holders.map((h) => (
            <div key={h.bondMint} className="flex items-center justify-between py-2">
              <span className="font-medium">
                {tokenByMint.get(h.bondMint)?.name || shortAddr(h.bondMint)}
              </span>
              <span className="text-slate-500">{h.quantity} bonos · ~{fmt(h.avgPrice)} medio</span>
            </div>
          ))}
        </div>
      </Card>

      {/* Compras */}
      <Card className="space-y-3">
        <h2 className="font-semibold">Compras realizadas</h2>
        {purchases.length === 0 && <p className="text-sm text-slate-500">Sin compras.</p>}
        {purchases.length > 0 && (
          <div className="divide-y text-sm">
            <div className="grid grid-cols-[1.5fr_1.5fr_1.2fr_1fr_1fr] gap-2 py-2 text-xs font-medium text-slate-400">
              <span>Bono</span>
              <span>Importe</span>
              <span>Próximo pago</span>
              <span>Pendientes</span>
              <span className="text-right">Firma</span>
            </div>
            {purchases.map((p) => {
              const token = tokenByMint.get(p.bondMint);
              const status =
                token?.fechaVencimiento && token.duracionAnios
                  ? couponStatus(
                      new Date(token.fechaVencimiento),
                      token.duracionAnios,
                      paidByBond.get(p.bondMint) ?? [],
                      now
                    )
                  : null;
              return (
                <div
                  key={p.signature}
                  className="grid grid-cols-[1.5fr_1.5fr_1.2fr_1fr_1fr] items-center gap-2 py-2"
                >
                  <span>{token?.name || shortAddr(p.bondMint)}</span>
                  <span className="text-slate-500">
                    {p.quantity} × {fmt(p.pricePerBond)} = {fmt(p.totalPaid)}
                  </span>
                  <span className="text-slate-500">
                    {status?.nextPaymentDate
                      ? status.nextPaymentDate.toLocaleDateString("es-ES")
                      : status
                      ? "Completado"
                      : "—"}
                  </span>
                  <span className="text-slate-500">
                    {status ? `${status.pendingPayments} de ${status.totalPayments}` : "—"}
                  </span>
                  <code
                    className="text-right text-xs text-slate-400"
                    title={p.signature}
                  >
                    {shortAddr(p.signature)}
                  </code>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Cupones */}
      <Card className="space-y-3">
        <h2 className="font-semibold">Cupones</h2>
        {coupons.length === 0 && <p className="text-sm text-slate-500">Sin movimientos de cupón.</p>}
        <div className="divide-y text-sm">
          {coupons.map((c, idx) => {
            const mine = c.breakdown.find((b) => b.owner === me);
            const isIssuer = c.issuer === me;
            return (
              <div key={idx} className="flex items-center justify-between py-2">
                <span>{tokenByMint.get(c.bondMint)?.name || shortAddr(c.bondMint)}</span>
                {isIssuer ? (
                  <Badge color="amber">Pagado: {fmt(c.totalPaid)}</Badge>
                ) : (
                  <Badge color="green">Recibido: {fmt(mine?.amount || 0)}</Badge>
                )}
                <span className="text-xs text-slate-400">
                  {new Date(c.createdAt).toLocaleDateString("es-ES")}
                </span>
              </div>
            );
          })}
        </div>
      </Card>

      {/* Direcciones de mints */}
      <Card className="space-y-2 text-sm">
        <h2 className="font-semibold">Direcciones de mints</h2>
        {tokens.map((t) => (
          <div key={t.mint} className="flex justify-between">
            <span className="text-slate-500">
              {t.name} <span className="text-slate-400">({t.kind})</span>
            </span>
            <code className="text-xs" title={t.mint}>
              {shortAddr(t.mint, 8)}
            </code>
          </div>
        ))}
      </Card>
    </div>
  );
}
