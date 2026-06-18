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
