"use client";

import { useEffect, useMemo, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { Button, Card, Field, Spinner, Stat } from "@/components/ui";
import { payCoupons, getTokenBalance, CouponRecipient } from "@/lib/solana";
import { listTokens, listHolders, listCoupons, saveCoupon } from "@/lib/api";
import { couponForHolder, couponStatus } from "@/lib/bonds";
import { useSimulatedNow } from "@/lib/clock";
import { fmt, fromBaseUnits, shortAddr } from "@/lib/format";
import type { TokenDoc, HolderDoc } from "@/lib/types";

export default function CuponesPage() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const now = useSimulatedNow();
  const [tokens, setTokens] = useState<TokenDoc[]>([]);
  const [bondMint, setBondMint] = useState("");
  const [paymentMint, setPaymentMint] = useState("");
  const [holders, setHolders] = useState<HolderDoc[]>([]);
  const [paidIndices, setPaidIndices] = useState<number[]>([]);
  const [reloadKey, setReloadKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const me = wallet.publicKey?.toBase58();

  useEffect(() => {
    listTokens().then(setTokens).catch(() => {});
  }, []);

  // Si cambia la wallet conectada, descartamos la selección anterior: esta
  // página es del emisor, y un bono elegido con otra wallet ya no aplica.
  // Sin esto, la nueva wallet heredaría la selección y podría firmar el pago.
  useEffect(() => {
    setBondMint("");
    setPaymentMint("");
    setMsg(null);
  }, [me]);

  // Bonos emitidos por la wallet conectada.
  const myBonds = useMemo(
    () => tokens.filter((t) => t.kind === "bono" && t.creator === me),
    [tokens, me]
  );
  const stablecoins = tokens.filter((t) => t.kind === "stablecoin");
  const bond = tokens.find((t) => t.mint === bondMint);
  const payment = tokens.find((t) => t.mint === paymentMint);

  useEffect(() => {
    if (!bondMint) {
      setHolders([]);
      setPaidIndices([]);
      return;
    }
    listHolders(bondMint).then(setHolders).catch(() => {});
    listCoupons(bondMint)
      .then((cs) =>
        setPaidIndices(
          cs
            .map((c) => c.couponIndex)
            .filter((i): i is number => typeof i === "number")
        )
      )
      .catch(() => {});
  }, [bondMint, reloadKey]);

  // Estado de cupones del bono: cuál toca pagar, cuántos quedan, si es el último.
  const status = useMemo(() => {
    if (!bond?.fechaVencimiento || !bond.duracionAnios) return null;
    return couponStatus(
      new Date(bond.fechaVencimiento),
      bond.duracionAnios,
      paidIndices,
      now
    );
  }, [bond, paidIndices, now]);

  // En el último cupón se devuelve además nominal + prima de reembolso.
  const incluirNominal = status?.isLast ?? false;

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
      // Solo el emisor del bono paga (y paga desde su propio saldo). Evita que,
      // tras cambiar de wallet, otra cuenta firme el pago de un bono ajeno.
      if (bond.creator !== wallet.publicKey.toBase58()) {
        throw new Error("Solo el emisor del bono puede pagar sus cupones");
      }
      if (breakdown.length === 0) throw new Error("No hay tenedores registrados");
      if (!status || status.nextUnpaidIndex === null) {
        throw new Error("Todos los cupones de este bono ya están pagados");
      }
      if (!status.isNextDue) {
        throw new Error(
          `El cupón #${status.nextUnpaidIndex} aún no ha vencido` +
            (status.nextPaymentDate
              ? ` (vence ${status.nextPaymentDate.toLocaleDateString("es-ES")})`
              : "")
        );
      }
      const couponIndex = status.nextUnpaidIndex;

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
        couponIndex,
        createdAt: new Date().toISOString(),
      });
      setReloadKey((k) => k + 1); // refresca cupones pagados → recalcula el control
      setMsg({
        ok: true,
        text: `Cupón #${couponIndex} pagado en ${sigs.length} lote(s).`,
      });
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
        El emisor paga el cupón a todos los tenedores: nominal × interés × nº de bonos. Cada cupón
        anual se paga una sola vez (control de pagos pendientes); el último devuelve también el
        nominal y la prima de reembolso.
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

        {bond && status && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm">
            {status.nextUnpaidIndex === null ? (
              <p className="font-medium text-green-700">
                Todos los cupones de este bono ({status.totalPayments}) están pagados.
              </p>
            ) : (
              <div className="space-y-1">
                <p>
                  Próximo cupón a pagar:{" "}
                  <span className="font-medium">
                    #{status.nextUnpaidIndex} de {status.totalPayments}
                  </span>
                  {status.nextPaymentDate && (
                    <span className="text-slate-500">
                      {" "}· vence {status.nextPaymentDate.toLocaleDateString("es-ES")}
                      {!status.isNextDue && " (aún no vencido)"}
                    </span>
                  )}
                </p>
                <p className="text-slate-500">
                  Pagados {status.paidCount} · pendientes {status.pendingPayments}
                </p>
                {status.isLast && (
                  <p className="text-amber-700">
                    Último cupón: incluye nominal + prima de reembolso.
                  </p>
                )}
              </div>
            )}
          </div>
        )}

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

        <Button
          onClick={onPay}
          disabled={
            busy ||
            breakdown.length === 0 ||
            status?.nextUnpaidIndex == null ||
            (status != null && !status.isNextDue)
          }
        >
          {busy ? (
            <Spinner />
          ) : status?.nextUnpaidIndex == null && bond ? (
            "Cupones al día"
          ) : status != null && !status.isNextDue ? (
            "Cupón aún no vencido"
          ) : (
            "Pagar cupón"
          )}
        </Button>
        {msg && (
          <p className={msg.ok ? "text-sm text-green-700" : "text-sm text-red-600"}>{msg.text}</p>
        )}
      </Card>
    </div>
  );
}
