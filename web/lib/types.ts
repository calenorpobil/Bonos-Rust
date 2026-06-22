// Tipos del modelo de datos en MongoDB (metadatos e índices).
// La fuente de verdad de balances/propiedad es Solana; aquí guardamos
// metadatos y un histórico para consultas rápidas.

export type TokenKind = "stablecoin" | "bono";

export interface TokenDoc {
  mint: string; // dirección del mint (clave natural)
  kind: TokenKind;
  name: string;
  symbol?: string;
  decimals: number;
  supply: number;
  creator: string; // wallet que lo creó
  createdAt: string; // ISO
  // Campos extra solo para bonos:
  nominal?: number;
  interes?: number; // % anual
  duracionAnios?: number;
  cuponAnual?: number;
  totalCupones?: number;
  fechaVencimiento?: string; // ISO
  primaReembolso?: number; // %
}

export interface PurchaseDoc {
  buyer: string;
  issuer: string;
  bondMint: string;
  paymentMint: string;
  quantity: number;
  pricePerBond: number; // legible
  totalPaid: number; // legible
  signature: string; // firma de la tx de Solana
  createdAt: string; // ISO
}

export interface HolderDoc {
  bondMint: string;
  owner: string;
  quantity: number; // saldo agregado conocido (indicativo; Solana es la verdad)
  avgPrice: number;
  updatedAt: string; // ISO
}

export interface CouponBreakdown {
  owner: string;
  bonds: number;
  amount: number; // legible recibido
}

export interface CouponPaymentDoc {
  bondMint: string;
  issuer: string;
  paymentMint: string;
  totalPaid: number; // legible
  breakdown: CouponBreakdown[];
  signatures: string[]; // una por lote
  createdAt: string; // ISO
  // Solo en pagos generados por el runner automático (reloj simulado):
  // índice 1-based del cupón anual pagado. Permite no pagar dos veces el mismo.
  couponIndex?: number;
  auto?: boolean; // pagado por la tesorería del servidor
}
