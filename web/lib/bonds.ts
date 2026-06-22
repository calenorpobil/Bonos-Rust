// Cálculos de negocio del bono (ver PROYECTO.md §3).

export interface BondParams {
  nominal: number; // valor facial (p.ej. 1000)
  interes: number; // % anual (p.ej. 4 = 4%)
  duracionAnios: number; // vida del bono en años
  supply: number; // nº de bonos emitidos
  fechaEmision?: Date; // por defecto: hoy
  primaReembolso?: number; // % extra al vencimiento (p.ej. 7)
}

export interface BondMetrics {
  cuponAnual: number; // nominal × interes% (por bono)
  totalCupones: number; // cuponAnual × duracion (por bono)
  fechaVencimiento: Date;
  primaReembolso: number; // importe de la prima por bono
  flujoUltimoAnio: number; // último cupón + nominal + prima
}

/** Calcula las métricas derivadas de un bono. */
export function computeBondMetrics(p: BondParams): BondMetrics {
  const cuponAnual = (p.nominal * p.interes) / 100;
  const totalCupones = cuponAnual * p.duracionAnios;
  const emision = p.fechaEmision ?? new Date();
  const fechaVencimiento = new Date(emision);
  fechaVencimiento.setFullYear(emision.getFullYear() + p.duracionAnios);
  const primaPct = p.primaReembolso ?? 0;
  const primaReembolso = (p.nominal * primaPct) / 100;
  const flujoUltimoAnio = cuponAnual + p.nominal + primaReembolso;
  return { cuponAnual, totalCupones, fechaVencimiento, primaReembolso, flujoUltimoAnio };
}

/** Importe del cupón para un tenedor: nominal × interes% × nº bonos. */
export function couponForHolder(nominal: number, interes: number, bonds: number): number {
  return (nominal * interes * bonds) / 100;
}

export interface CouponSchedule {
  totalPayments: number; // nº total de cupones anuales del bono
  pendingPayments: number; // cupones aún por pagar (fecha >= hoy)
  nextPaymentDate: Date | null; // próxima fecha de pago, o null si ya venció
}

/**
 * Fechas de los cupones anuales. Hay `duracionAnios` cupones; el último
 * coincide con `fechaVencimiento`. La emisión se deriva restando la duración a
 * la fecha de vencimiento. Devuelve las fechas ordenadas (1ª … última).
 */
export function couponDates(fechaVencimiento: Date, duracionAnios: number): Date[] {
  const total = Math.max(0, Math.floor(duracionAnios));
  const emision = new Date(fechaVencimiento);
  emision.setFullYear(fechaVencimiento.getFullYear() - total);

  const dates: Date[] = [];
  for (let k = 1; k <= total; k++) {
    const d = new Date(emision);
    d.setFullYear(emision.getFullYear() + k);
    dates.push(d);
  }
  return dates;
}

/**
 * Calendario de cupones anuales relativo a `now`: total, cuántos quedan
 * pendientes (fecha >= ahora) y la próxima fecha de pago.
 */
export function couponSchedule(
  fechaVencimiento: Date,
  duracionAnios: number,
  now: Date = new Date()
): CouponSchedule {
  const dates = couponDates(fechaVencimiento, duracionAnios);
  const pending = dates.filter((d) => d >= now);
  return {
    totalPayments: dates.length,
    pendingPayments: pending.length,
    nextPaymentDate: pending[0] ?? null,
  };
}
