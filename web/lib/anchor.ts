// Librería cliente del programa Anchor. Encapsula toda la interacción con el
// programa (PDAs, escrow, instrucciones firmadas, lecturas) para no repetir
// lógica en las páginas ni en el MCP server.
import { AnchorProvider, Program, BN, Idl } from "@coral-xyz/anchor";
import {
  Connection,
  PublicKey,
  Transaction,
  VersionedTransaction,
} from "@solana/web3.js";
import {
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { BON_PROGRAM_IDL, PROGRAM_ID, BondListingAccount } from "../idl/bon_program";
import { LISTING_SEED } from "./constants";

/** Interfaz mínima de wallet compatible con AnchorProvider (browser o servidor). */
export interface AnchorCompatibleWallet {
  publicKey: PublicKey;
  signTransaction: <T extends Transaction | VersionedTransaction>(tx: T) => Promise<T>;
  signAllTransactions: <T extends Transaction | VersionedTransaction>(txs: T[]) => Promise<T[]>;
}

/** Instancia el programa desde el IDL y el Program ID. */
export function getProgram(
  connection: Connection,
  wallet: AnchorCompatibleWallet
): Program<Idl> {
  // `AnchorProvider` acepta cualquier wallet con publicKey + firma; el wallet
  // del adapter (sin `payer`) es estructuralmente compatible.
  const provider = new AnchorProvider(connection, wallet as any, {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  return new Program(BON_PROGRAM_IDL, provider);
}

/** Deriva la PDA del listado: seeds = ["listing", issuer, bond_mint]. */
export function deriveListingPda(
  issuer: PublicKey,
  bondMint: PublicKey
): [PublicKey, number] {
  return PublicKey.findProgramAddressSync(
    [Buffer.from(LISTING_SEED), issuer.toBuffer(), bondMint.toBuffer()],
    PROGRAM_ID
  );
}

/** ATA de escrow propiedad de la PDA del listado (offcurve permitido). */
export function getEscrowAddress(
  bondMint: PublicKey,
  listingPda: PublicKey
): PublicKey {
  return getAssociatedTokenAddressSync(bondMint, listingPda, true);
}

export interface InitListingArgs {
  bondMint: PublicKey;
  paymentMint: PublicKey;
  quantity: BN;
  pricePerBond: BN;
}

/** initialize_bond_listing — deposita los bonos en el escrow. */
export async function initializeListing(
  program: Program<Idl>,
  issuer: PublicKey,
  args: InitListingArgs
): Promise<string> {
  const [listing] = deriveListingPda(issuer, args.bondMint);
  const escrow = getEscrowAddress(args.bondMint, listing);
  const issuerBondAta = getAssociatedTokenAddressSync(args.bondMint, issuer);

  return program.methods
    .initializeBondListing(args.quantity, args.pricePerBond)
    .accountsPartial({
      issuer,
      bondMint: args.bondMint,
      paymentMint: args.paymentMint,
      issuerBondAta,
      listing,
      escrow,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    })
    .rpc();
}

/** add_inventory — añade un lote más al listado existente. */
export async function addInventory(
  program: Program<Idl>,
  issuer: PublicKey,
  bondMint: PublicKey,
  quantity: BN
): Promise<string> {
  const [listing] = deriveListingPda(issuer, bondMint);
  const escrow = getEscrowAddress(bondMint, listing);
  const issuerBondAta = getAssociatedTokenAddressSync(bondMint, issuer);

  return program.methods
    .addInventory(quantity)
    .accountsPartial({
      issuer,
      bondMint,
      listing,
      issuerBondAta,
      escrow,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .rpc();
}

export interface PurchaseArgs {
  issuer: PublicKey;
  bondMint: PublicKey;
  paymentMint: PublicKey;
  quantity: BN;
}

/** purchase_bond — compra atómica (pago + entrega en una transacción). */
export async function purchaseBond(
  program: Program<Idl>,
  buyer: PublicKey,
  args: PurchaseArgs
): Promise<string> {
  const [listing] = deriveListingPda(args.issuer, args.bondMint);
  const escrow = getEscrowAddress(args.bondMint, listing);
  const buyerBondAta = getAssociatedTokenAddressSync(args.bondMint, buyer);
  const buyerPaymentAta = getAssociatedTokenAddressSync(args.paymentMint, buyer);
  const issuerPaymentAta = getAssociatedTokenAddressSync(args.paymentMint, args.issuer);

  return program.methods
    .purchaseBond(args.quantity)
    .accountsPartial({
      buyer,
      issuer: args.issuer,
      bondMint: args.bondMint,
      paymentMint: args.paymentMint,
      listing,
      escrow,
      buyerBondAta,
      buyerPaymentAta,
      issuerPaymentAta,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
    })
    .rpc();
}

/** update_price — solo el emisor. */
export async function updatePrice(
  program: Program<Idl>,
  issuer: PublicKey,
  bondMint: PublicKey,
  newPrice: BN
): Promise<string> {
  const [listing] = deriveListingPda(issuer, bondMint);
  return program.methods
    .updatePrice(newPrice)
    .accountsPartial({ issuer, listing })
    .rpc();
}

/** cancel_listing — devuelve bonos al emisor y cierra el listado. */
export async function cancelListing(
  program: Program<Idl>,
  issuer: PublicKey,
  bondMint: PublicKey
): Promise<string> {
  const [listing] = deriveListingPda(issuer, bondMint);
  const escrow = getEscrowAddress(bondMint, listing);
  const issuerBondAta = getAssociatedTokenAddressSync(bondMint, issuer);
  return program.methods
    .cancelListing()
    .accountsPartial({
      issuer,
      bondMint,
      listing,
      escrow,
      issuerBondAta,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .rpc();
}

export interface ListingView extends BondListingAccount {
  address: string;
}

/** Lee un listado por su PDA. */
export async function fetchListing(
  program: Program<Idl>,
  listingPda: PublicKey
): Promise<BondListingAccount> {
  return (await (program.account as any).bondListing.fetch(
    listingPda
  )) as BondListingAccount;
}

/**
 * Lee el listado de un bono por (emisor, bono); devuelve `null` si la PDA no
 * existe todavía. Útil para decidir entre `initialize_bond_listing` (nuevo) y
 * `add_inventory` (ya existe): el programa usa `init`, así que re-inicializar
 * una PDA existente revienta con "account already in use".
 */
export async function fetchListingByBond(
  program: Program<Idl>,
  issuer: PublicKey,
  bondMint: PublicKey
): Promise<BondListingAccount | null> {
  const [pda] = deriveListingPda(issuer, bondMint);
  return (await (program.account as any).bondListing.fetchNullable(
    pda
  )) as BondListingAccount | null;
}

/**
 * Lee los listados de un conjunto conocido de bonos (mint + emisor) derivando
 * sus PDAs y leyéndolas con getMultipleAccounts (`fetchMultiple`).
 *
 * Evita `bondListing.all()` (getProgramAccounts), que escanea todas las cuentas
 * del programa y está bloqueado en el tier gratuito de Alchemy. La lista de
 * bonos conocidos vive en Mongo, donde `creator` es el emisor del listado.
 */
export async function fetchAllListings(
  program: Program<Idl>,
  bonds: { mint: string; issuer: string }[]
): Promise<ListingView[]> {
  if (bonds.length === 0) return [];
  const pdas = bonds.map(
    ({ mint, issuer }) =>
      deriveListingPda(new PublicKey(issuer), new PublicKey(mint))[0]
  );
  const accounts: (BondListingAccount | null)[] = await (
    program.account as any
  ).bondListing.fetchMultiple(pdas);

  const out: ListingView[] = [];
  accounts.forEach((acc, i) => {
    if (acc) out.push({ address: pdas[i].toBase58(), ...acc });
  });
  return out;
}

export { BN, PublicKey };
