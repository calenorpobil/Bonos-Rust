"use client";
// Panel flotante de "viaje en el tiempo" (modo demo).
//
// Permite avanzar el reloj simulado (lib/clock) para probar el calendario de
// cupones sin esperar tiempo real: avanza días/meses/años y observa cómo
// cambian "próximo pago" y "pagos pendientes" en Mis bonos. El reloj NO paga
// cupones: solo cambia la fecha simulada. El pago lo ejecuta el emisor a mano
// desde la página de Cupones, una vez que el cupón ha vencido.

import { useEffect, useState } from "react";
import {
  advanceDays,
  advanceMonths,
  advanceYears,
  getOffset,
  resetClock,
  useSimulatedNow,
} from "@/lib/clock";

export function TimeTravel() {
  const now = useSimulatedNow();
  const [open, setOpen] = useState(false);
  // El offset vive en localStorage, así que solo existe en el cliente. Hasta
  // que montamos, renderizamos la versión "neutra" (igual que el servidor) para
  // evitar el desajuste de hidratación.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const offset = getOffset();
  const active = mounted && offset !== 0;
  const offsetDays = Math.round(offset / 86_400_000);

  // Solo avanza el reloj simulado: no paga cupones. Las vistas que dependen de
  // la fecha (próximo pago, pendientes, botón "Pagar cupón") se recalculan
  // solas porque escuchan el reloj con useSimulatedNow.
  const onReset = () => {
    resetClock();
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
              <Btn onClick={() => advanceDays(1)}>+1 día</Btn>
              <Btn onClick={() => advanceMonths(1)}>+1 mes</Btn>
              <Btn onClick={() => advanceYears(1)}>+1 año</Btn>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              <Btn onClick={() => advanceDays(-1)}>−1 día</Btn>
              <Btn onClick={() => advanceMonths(-1)}>−1 mes</Btn>
              <Btn onClick={() => advanceYears(-1)}>−1 año</Btn>
            </div>
          </div>

          <p className="text-xs text-slate-500">
            El reloj solo cambia la fecha. El emisor paga los cupones vencidos
            desde la página de Cupones.
          </p>

          <button
            onClick={onReset}
            disabled={!active}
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
