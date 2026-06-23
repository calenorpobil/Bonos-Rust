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

export interface CouponStatus {
  totalPayments: number; // nº total de cupones anuales del bono
  paidCount: number; // cupones ya pagados (según `paidIndices`)
  pendingPayments: number; // cupones aún por pagar (total − pagados)
  nextUnpaidIndex: number | null; // índice 1-based del próximo cupón sin pagar
  nextPaymentDate: Date | null; // fecha de ese próximo cupón, o null si no queda ninguno
  isNextDue: boolean; // el próximo cupón sin pagar ya venció (fecha <= now)
  isLast: boolean; // el próximo cupón sin pagar es el último (devuelve nominal + prima)
  dates: Date[]; // calendario completo de fechas de cupón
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
 * Estado de cupones de un bono según los cupones realmente pagados
 * (`paidIndices`, índices 1-based ya abonados). A diferencia de un cálculo por
 * fecha, esto refleja los pagos efectivos: cuántos cupones quedan pendientes,
 * cuál es el siguiente sin pagar y si ya venció. Es la base del control que
 * impide pagar dos veces el mismo cupón.
 */
export function couponStatus(
  fechaVencimiento: Date,
  duracionAnios: number,
  paidIndices: Iterable<number>,
  now: Date = new Date()
): CouponStatus {
  const dates = couponDates(fechaVencimiento, duracionAnios);
  const total = dates.length;
  const paid = new Set<number>();
  for (const i of paidIndices) {
    if (i >= 1 && i <= total) paid.add(i);
  }
  let nextUnpaidIndex: number | null = null;
  for (let i = 1; i <= total; i++) {
    if (!paid.has(i)) {
      nextUnpaidIndex = i;
      break;
    }
  }
  const nextPaymentDate = nextUnpaidIndex ? dates[nextUnpaidIndex - 1] : null;
  return {
    totalPayments: total,
    paidCount: paid.size,
    pendingPayments: total - paid.size,
    nextUnpaidIndex,
    nextPaymentDate,
    isNextDue: nextPaymentDate ? nextPaymentDate <= now : false,
    isLast: nextUnpaidIndex === total,
    dates,
  };
}
