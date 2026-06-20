import { clusterApiUrl } from "@solana/web3.js";

/** Endpoint RPC del validador local (configurable por entorno). */
export const RPC_URL =
  process.env.NEXT_PUBLIC_RPC_URL || "http://127.0.0.1:8899";

/** Program ID del programa Anchor desplegado. */
export const PROGRAM_ID_STR =
  process.env.NEXT_PUBLIC_PROGRAM_ID ||
  "ApaCC2fkZHYkwxSFwBUf6n2P1gQSqMcy5TfyoBvTRvt7";

/** Fallback (no usado en localnet) por si se apunta a un cluster público. */
export const FALLBACK_DEVNET = clusterApiUrl("devnet");

/** Seed raíz de la PDA del listado (debe coincidir con el programa). */
export const LISTING_SEED = "listing";

/**
 * Pubkey del faucet (base58), expuesta al cliente para fondearlo al crear una
 * stablecoin. Debe ser la pubkey correspondiente a FAUCET_SECRET_KEY del
 * servidor. Vacía => no se fondea el faucet al crear tokens.
 */
export const FAUCET_PUBKEY = process.env.NEXT_PUBLIC_FAUCET_PUBKEY || "";

/** Fondeo por defecto del faucet al crear una stablecoin (unidades legibles). */
export const FAUCET_FUND_DEFAULT = 1_000_000;

/** Decimales por defecto de los tokens del sistema. */
export const STABLE_DECIMALS = 2; // estilo EuroCC / USD
export const BOND_DECIMALS = 0; // 1 token = 1 bono
