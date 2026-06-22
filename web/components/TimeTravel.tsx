"use client";
// Panel flotante de "viaje en el tiempo" (modo demo).
//
// Permite avanzar el reloj simulado (lib/clock) para probar el calendario de
// cupones sin esperar tiempo real: avanza días/meses/años y observa cómo
// cambian "próximo pago" y "pagos pendientes" en Mis bonos, y paga los cupones
// que vayan venciendo desde la página de Cupones.

import { useState } from "react";
import {
  advanceDays,
  advanceMonths,
  advanceYears,
  getOffset,
  resetClock,
  simulatedNow,
  useSimulatedNow,
} from "@/lib/clock";
import { runDueCoupons } from "@/lib/api";

export function TimeTravel() {
  const now = useSimulatedNow();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const offset = getOffset();
  const active = offset !== 0;
  const offsetDays = Math.round(offset / 86_400_000);

  // Avanza el reloj y, acto seguido, paga (tesorería) los cupones que hayan
  // vencido a la nueva fecha. Idempotente: solo paga lo que falte.
  const bump = async (action: () => void) => {
    action();
    setBusy(true);
    setMsg(null);
    try {
      const res = await runDueCoupons(simulatedNow().toISOString());
      const n = res.paid.length;
      const total = res.paid.reduce((s, p) => s + p.totalPaid, 0);
      setMsg(
        n > 0
          ? { ok: true, text: `Pagados ${n} cupón(es): ${total.toFixed(2)} en total.` }
          : { ok: true, text: "Sin cupones vencidos por pagar." }
      );
      // Avisa a la app para que refresque saldos / pendientes.
      window.dispatchEvent(new Event("coupons-paid"));
    } catch (e: any) {
      setMsg({ ok: false, text: e.message || "Error pagando cupones" });
    } finally {
      setBusy(false);
    }
  };

  const onReset = () => {
    resetClock();
    setMsg(null);
  };

  return (
    <div className="fixed bottom-4 right-4 z-50 text-sm">
      {open ? (
        <div className="w-64 space-y-3 rounded-xl border border-slate-300 bg-white p-4 shadow-lg">
          <div className="flex items-center justify-between">
            <span className="font-semibold">⏱️ Tiempo (demo)</span>
            <button
              onClick={() => setOpen(false)}
              className="rounded px-1 text-slate-400 hover:text-slate-700"
              aria-label="Cerrar"
            >
              ✕
            </button>
          </div>

          <div className="rounded-lg bg-slate-50 px-3 py-2">
            <div className="text-xs text-slate-500">Fecha simulada</div>
            <div className="font-semibold">
              {now.toLocaleDateString("es-ES", {
                day: "2-digit",
                month: "long",
                year: "numeric",
              })}
            </div>
            {active && (
              <div className="text-xs text-amber-600">
                {offsetDays >= 0 ? "+" : ""}
                {offsetDays} días respecto a hoy
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="grid grid-cols-3 gap-1.5">
              <Btn disabled={busy} onClick={() => bump(() => advanceDays(1))}>+1 día</Btn>
              <Btn disabled={busy} onClick={() => bump(() => advanceMonths(1))}>+1 mes</Btn>
              <Btn disabled={busy} onClick={() => bump(() => advanceYears(1))}>+1 año</Btn>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <Btn disabled={busy} onClick={() => bump(() => advanceDays(-1))}>−1 día</Btn>
              <Btn disabled={busy} onClick={() => bump(() => advanceMonths(-1))}>−1 mes</Btn>
              <Btn disabled={busy} onClick={() => bump(() => advanceYears(-1))}>−1 año</Btn>
            </div>
          </div>

          {busy && <p className="text-xs text-slate-500">Pagando cupones vencidos…</p>}
          {msg && (
            <p className={msg.ok ? "text-xs text-green-700" : "text-xs text-red-600"}>
              {msg.text}
            </p>
          )}

          <button
            onClick={onReset}
            disabled={!active || busy}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium hover:bg-slate-100 disabled:opacity-40"
          >
            Volver al tiempo real
          </button>
        </div>
      ) : (
        <button
          onClick={() => setOpen(true)}
          className={
            "rounded-full border px-3 py-2 shadow-lg backdrop-blur " +
            (active
              ? "border-amber-300 bg-amber-50 text-amber-700"
              : "border-slate-300 bg-white text-slate-600 hover:bg-slate-100")
          }
          title="Reloj simulado (demo)"
        >
          ⏱️{" "}
          {active
            ? now.toLocaleDateString("es-ES", { day: "2-digit", month: "short", year: "numeric" })
            : "Tiempo"}
        </button>
      )}
    </div>
  );
}

function Btn({
  onClick,
  children,
  disabled,
}: {
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-medium hover:bg-slate-100 disabled:opacity-40"
    >
      {children}
    </button>
  );
}
