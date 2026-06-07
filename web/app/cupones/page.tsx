"use client";

import { useEffect, useMemo, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { Button, Card, Field, Spinner, Stat } from "@/components/ui";
import { payCoupons, getTokenBalance, CouponRecipient } from "@/lib/solana";
import { listTokens, listHolders, saveCoupon } from "@/lib/api";
import { couponForHolder } from "@/lib/bonds";
import { fmt, fromBaseUnits, shortAddr } from "@/lib/format";
import type { TokenDoc, HolderDoc } from "@/lib/types";

export default function CuponesPage() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const [tokens, setTokens] = useState<TokenDoc[]>([]);
  const [bondMint, setBondMint] = useState("");
  const [paymentMint, setPaymentMint] = useState("");
  const [holders, setHolders] = useState<HolderDoc[]>([]);
  const [incluirNominal, setIncluirNominal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    listTokens().then(setTokens).catch(() => {});
  }, []);

  // Bonos emitidos por la wallet conectada.
  const myBonds = useMemo(
    () =>
      tokens.filter(
        (t) => t.kind === "bono" && t.creator === wallet.publicKey?.toBase58()
      ),
    [tokens, wallet.publicKey]
  );
  const stablecoins = tokens.filter((t) => t.kind === "stablecoin");
  const bond = tokens.find((t) => t.mint === bondMint);
  const payment = tokens.find((t) => t.mint === paymentMint);

  useEffect(() => {
    if (!bondMint) {
      setHolders([]);
      return;
    }
    listHolders(bondMint).then(setHolders).catch(() => {});
  }, [bondMint]);

  // Desglose de pago por tenedor.
  const breakdown = useMemo<CouponRecipient[]>(() => {
    if (!bond) return [];
    return holders
      .filter((h) => h.quantity > 0)
      .map((h) => {
        let amount = couponForHolder(bond.nominal || 0, bond.interes || 0, h.quantity);
        if (incluirNominal) {
          amount += (bond.nominal || 0) * h.quantity;
          amount += ((bond.primaReembolso || 0) / 100) * (bond.nominal || 0) * h.quantity;
        }
        return { owner: new PublicKey(h.owner), amount };
      });
  }, [holders, bond, incluirNominal]);

  const total = breakdown.reduce((s, r) => s + r.amount, 0);

  const onPay = async () => {
    setBusy(true);
    setMsg(null);
    try {
      if (!wallet.publicKey) throw new Error("Conecta tu wallet");
      if (!bond || !payment) throw new Error("Selecciona bono y stablecoin");
      if (breakdown.length === 0) throw new Error("No hay tenedores registrados");

      // Validar balance del emisor.
      const bal = await getTokenBalance(connection, new PublicKey(paymentMint), wallet.publicKey);
      if (fromBaseUnits(bal, payment.decimals) < total) {
        throw new Error("Saldo de stablecoin insuficiente para pagar los cupones");
      }

      const sigs = await payCoupons(
        connection,
        wallet,
        new PublicKey(paymentMint),
        payment.decimals,
        breakdown
      );

      await saveCoupon({
        bondMint,
        issuer: wallet.publicKey.toBase58(),
        paymentMint,
        totalPaid: total,
        breakdown: holders
          .filter((h) => h.quantity > 0)
          .map((h, i) => ({ owner: h.owner, bonds: h.quantity, amount: breakdown[i].amount })),
        signatures: sigs,
        createdAt: new Date().toISOString(),
      });
      setMsg({ ok: true, text: `Cupones pagados en ${sigs.length} lote(s).` });
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Pago de cupones</h1>
      <p className="text-slate-600">
        El emisor paga el cupón a todos los tenedores: nominal × interés × nº de bonos. En el último
        año puede devolver también el nominal y la prima de reembolso.
      </p>

      <Card className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Bono (emitido por ti)">
            <select
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              value={bondMint}
              onChange={(e) => setBondMint(e.target.value)}
            >
              <option value="">—</option>
              {myBonds.map((b) => (
                <option key={b.mint} value={b.mint}>
                  {b.name} ({b.interes}% · nominal {b.nominal}€)
                </option>
              ))}
            </select>
          </Field>
          <Field label="Stablecoin de pago">
            <select
              className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              value={paymentMint}
              onChange={(e) => setPaymentMint(e.target.value)}
            >
              <option value="">—</option>
              {stablecoins.map((s) => (
                <option key={s.mint} value={s.mint}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={incluirNominal}
            onChange={(e) => setIncluirNominal(e.target.checked)}
          />
          Último año: devolver nominal + prima de reembolso
        </label>

        <div className="grid grid-cols-3 gap-2">
          <Stat label="Tenedores" value={breakdown.length} />
          <Stat label="Total a pagar" value={`${fmt(total)} ${payment?.symbol || ""}`} />
          <Stat label="Lotes" value={Math.ceil(breakdown.length / 8) || 0} />
        </div>

        {holders.length > 0 && (
          <div className="divide-y text-sm">
            {holders
              .filter((h) => h.quantity > 0)
              .map((h, i) => (
                <div key={h.owner} className="flex justify-between py-1.5">
                  <span title={h.owner}>{shortAddr(h.owner, 6)}</span>
                  <span className="text-slate-500">{h.quantity} bonos</span>
                  <span className="font-medium">{fmt(breakdown[i]?.amount || 0)} {payment?.symbol}</span>
                </div>
              ))}
          </div>
        )}

        <Button onClick={onPay} disabled={busy || breakdown.length === 0}>
          {busy ? <Spinner /> : "Pagar cupones"}
        </Button>
        {msg && (
          <p className={msg.ok ? "text-sm text-green-700" : "text-sm text-red-600"}>{msg.text}</p>
        )}
      </Card>
    </div>
  );
}
