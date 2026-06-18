import { BN } from "@coral-xyz/anchor";

/** Convierte una cantidad legible a unidades base (bigint). */
export function toBaseUnits(amount: number, decimals: number): bigint {
  return BigInt(Math.round(amount * 10 ** decimals));
}

/** Convierte unidades base a número legible. */
export function fromBaseUnits(amount: bigint | BN | number, decimals: number): number {
  const n = typeof amount === "bigint" ? Number(amount) : Number(amount.toString());
  return n / 10 ** decimals;
}

/** BN en unidades base. */
export function toBN(amount: number, decimals: number): BN {
  return new BN(Math.round(amount * 10 ** decimals).toString());
}

/** Formatea estilo es-ES con N decimales. */
export function fmt(value: number, decimals = 2): string {
  return value.toLocaleString("es-ES", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** Acorta una dirección base58 para mostrarla. */
export function shortAddr(addr: string, chars = 4): string {
  if (!addr) return "";
  return `${addr.slice(0, chars)}…${addr.slice(-chars)}`;
}
