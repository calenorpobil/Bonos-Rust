// Tipos del IDL para usar con @coral-xyz/anchor.
//
// El JSON es la fuente de verdad (generado por `anchor build` →
// target/idl/bon_program.json, copiado aquí). Aquí exponemos el JSON tipado y
// el tipo TS del estado decodificado del listado.
import { PublicKey } from "@solana/web3.js";
import type { BN, Idl } from "@coral-xyz/anchor";
import idlJson from "./bon_program.json";

export const BON_PROGRAM_IDL = idlJson as Idl;

/** Program ID del programa desplegado (coincide con idl.address). */
export const PROGRAM_ID = new PublicKey((idlJson as { address: string }).address);

/** Estado on-chain decodificado de un listado de bonos. */
export interface BondListingAccount {
  issuer: PublicKey;
  bondMint: PublicKey;
  paymentMint: PublicKey;
  pricePerBond: BN;
  available: BN;
  bump: number;
  active: boolean;
}
