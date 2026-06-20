// Instrucción CreateMetadataAccountV3 del programa Token Metadata de Metaplex,
// construida a mano (sin dependencias de @metaplex-foundation).
//
// Por qué: un SPL token creado solo con InitializeMint NO tiene nombre/símbolo
// on-chain; su único identificador es la dirección del mint. El nombre legible
// vive en una cuenta PDA de este programa. Añadiendo esta instrucción a la misma
// transacción de creación, el token nace ya con nombre on-chain.
import {
  PublicKey,
  SystemProgram,
  TransactionInstruction,
} from "@solana/web3.js";

/** Programa de Token Metadata de Metaplex (mismo ID en devnet y mainnet). */
export const METADATA_PROGRAM_ID = new PublicKey(
  "metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s"
);

/** Límites del layout de Metaplex (se truncan para no pasar de borsh). */
export const NAME_MAX = 32;
export const SYMBOL_MAX = 10;

/** PDA de metadata Metaplex para un mint dado. */
export function metadataPda(mint: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("metadata"), METADATA_PROGRAM_ID.toBuffer(), mint.toBuffer()],
    METADATA_PROGRAM_ID
  )[0];
}

/** Serializa una string borsh: u32 LE de longitud + bytes UTF-8. */
function borshString(s: string): Buffer {
  const bytes = Buffer.from(s, "utf8");
  const len = Buffer.alloc(4);
  len.writeUInt32LE(bytes.length, 0);
  return Buffer.concat([len, bytes]);
}

/**
 * Datos de CreateMetadataAccountV3 (discriminador 33).
 * Layout: u8(33) + DataV2 + isMutable(bool) + collectionDetails(Option=None).
 * DataV2 = name + symbol + uri + sellerFeeBasisPoints(u16) +
 *          creators(Option=None) + collection(Option=None) + uses(Option=None).
 */
function instructionData(name: string, symbol: string, uri: string): Buffer {
  return Buffer.concat([
    Buffer.from([33]), // discriminador CreateMetadataAccountV3
    borshString(name),
    borshString(symbol),
    borshString(uri),
    Buffer.alloc(2), // sellerFeeBasisPoints = 0
    Buffer.from([0]), // creators: None
    Buffer.from([0]), // collection: None
    Buffer.from([0]), // uses: None
    Buffer.from([1]), // isMutable: true
    Buffer.from([0]), // collectionDetails: None
  ]);
}

/**
 * Instrucción que crea la metadata on-chain de `mint`. La autoridad de
 * acuñación y el pagador son la wallet conectada (que acaba de crear el mint).
 */
export function createMetadataInstruction(params: {
  mint: PublicKey;
  mintAuthority: PublicKey;
  payer: PublicKey;
  name: string;
  symbol: string;
  uri?: string;
}): TransactionInstruction {
  const { mint, mintAuthority, payer, name, symbol, uri = "" } = params;
  return new TransactionInstruction({
    programId: METADATA_PROGRAM_ID,
    keys: [
      { pubkey: metadataPda(mint), isSigner: false, isWritable: true }, // metadata
      { pubkey: mint, isSigner: false, isWritable: false }, // mint
      { pubkey: mintAuthority, isSigner: true, isWritable: false }, // mintAuthority
      { pubkey: payer, isSigner: true, isWritable: true }, // payer
      { pubkey: mintAuthority, isSigner: false, isWritable: false }, // updateAuthority
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: instructionData(
      name.slice(0, NAME_MAX),
      symbol.slice(0, SYMBOL_MAX),
      uri
    ),
  });
}
