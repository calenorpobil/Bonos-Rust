// Reloj simulado para pruebas (modo demo).
//
// Permite "hacer pasar el tiempo" en la UI sin esperar años reales: guardamos
// un desfase (offset) en localStorage y la UI lo usa como "ahora" en lugar de
// new Date(). Útil para probar el calendario de cupones (próximo pago /
// pagos pendientes) y los pagos del emisor.
//
// NO afecta a la blockchain ni al backend: es solo una vista del tiempo en el
// cliente. Los pagos de cupón los sigue ejecutando el emisor manualmente.

import { useSyncExternalStore } from "react";

const KEY = "demo-clock-offset-ms";
const listeners = new Set<() => void>();

export function getOffset(): number {
  if (typeof window === "undefined") return 0;
  return Number(window.localStorage.getItem(KEY) || 0);
}

function setOffset(ms: number) {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(KEY, String(ms));
  listeners.forEach((l) => l());
}

/** "Ahora" según el reloj simulado (tiempo real + desfase). */
export function simulatedNow(): Date {
  return new Date(Date.now() + getOffset());
}

/** Avanza/atrasa el reloj un número de milisegundos. */
export function advanceTime(ms: number) {
  setOffset(getOffset() + ms);
}

/** Avanza N días de calendario (acepta negativos). */
export function advanceDays(n: number) {
  advanceTime(n * 86_400_000);
}

/** Avanza N meses de calendario exactos respecto al "ahora" simulado. */
export function advanceMonths(n: number) {
  const now = simulatedNow();
  const target = new Date(now);
  target.setMonth(now.getMonth() + n);
  advanceTime(target.getTime() - now.getTime());
}

/** Avanza N años de calendario exactos respecto al "ahora" simulado. */
export function advanceYears(n: number) {
  const now = simulatedNow();
  const target = new Date(now);
  target.setFullYear(now.getFullYear() + n);
  advanceTime(target.getTime() - now.getTime());
}

/** Vuelve al tiempo real. */
export function resetClock() {
  setOffset(0);
}

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

/**
 * Hook que devuelve el "ahora" simulado y re-renderiza cuando se modifica el
 * reloj. La instantánea es el offset (estable); la fecha se deriva en render.
 */
export function useSimulatedNow(): Date {
  const offset = useSyncExternalStore(subscribe, getOffset, () => 0);
  return new Date(Date.now() + offset);
}

/** Offset actual (ms) como valor estable, útil como dependencia de efectos. */
export function useClockOffset(): number {
  return useSyncExternalStore(subscribe, getOffset, () => 0);
}
