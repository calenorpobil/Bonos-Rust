#!/usr/bin/env node
// MCP server de la dApp de bonos. Expone como tools las operaciones del sistema
// reutilizando el IDL y la librería cliente (mcp/src/solana.ts).
//
// Transporte: stdio (para integrarlo en Claude u otros clientes MCP).
// Firma server-side con la Keypair de MCP_SECRET_KEY (operador).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  createMint,
  mintTo,
  getOrCreateAssociatedTokenAccount,
  transferChecked,
  getMint,
} from "@solana/spl-token";
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import {
  getConnection,
  getOperatorKeypair,
  getProgram,
  NodeWallet,
  deriveListingPda,
  getEscrow,
  tokenBalance,
  parsePubkey,
  BN,
  PublicKey,
  TOKEN_PROGRAM_ID,
  ASSOCIATED_TOKEN_PROGRAM_ID,
} from "./solana.js";

const BOND_DECIMALS = 0;

function ok(text: string) {
  return { content: [{ type: "text" as const, text }] };
}
function fail(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return { content: [{ type: "text" as const, text: `ERROR: ${msg}` }], isError: true };
}

const server = new McpServer({ name: "bonos-mcp", version: "0.1.0" });

// ---------------------------------------------------------------------------
// crear_bono
// ---------------------------------------------------------------------------
server.tool(
  "crear_bono",
  "Crea un token de bono (mint) con el operador como autoridad y acuña el supply.",
  {
    nombre: z.string().describe("Nombre del bono"),
    supply: z.number().int().positive().describe("Número de bonos a emitir"),
    nominal: z.number().positive().describe("Valor nominal de cada bono"),
    interes: z.number().nonnegative().describe("Interés anual en % (p.ej. 4)"),
    duracion: z.number().int().positive().describe("Duración en años"),
  },
  async ({ nombre, supply, nominal, interes, duracion }) => {
    try {
      const connection = getConnection();
      const op = getOperatorKeypair();
      const mint = await createMint(connection, op, op.publicKey, null, BOND_DECIMALS);
      const ata = await getOrCreateAssociatedTokenAccount(connection, op, mint, op.publicKey);
      await mintTo(connection, op, mint, ata.address, op, BigInt(supply));

      const cuponAnual = (nominal * interes) / 100;
      const vencimiento = new Date();
      vencimiento.setFullYear(vencimiento.getFullYear() + duracion);

      return ok(
        JSON.stringify(
          {
            bondMint: mint.toBase58(),
            nombre,
            supply,
            nominal,
            interes,
            duracion,
            cuponAnual,
            totalCupones: cuponAnual * duracion,
            fechaVencimiento: vencimiento.toISOString().slice(0, 10),
          },
          null,
          2
        )
      );
    } catch (e) {
      return fail(e);
    }
  }
);

// ---------------------------------------------------------------------------
// comprar_bono (compra atómica vía el programa Anchor)
// ---------------------------------------------------------------------------
server.tool(
  "comprar_bono",
  "Compra atómica de bonos de un listado activo (paga stablecoin y recibe bonos en una sola tx).",
  {
    issuer: z.string().describe("Pubkey del emisor/propietario del listado"),
    bondMint: z.string().describe("Pubkey del mint del bono"),
    paymentMint: z.string().describe("Pubkey del mint de la stablecoin de pago"),
    quantity: z.number().int().positive().describe("Número de bonos a comprar"),
  },
  async ({ issuer, bondMint, paymentMint, quantity }) => {
    try {
      const connection = getConnection();
      const op = getOperatorKeypair();
      const program = getProgram(connection, new NodeWallet(op));

      const issuerPk = parsePubkey(issuer, "issuer");
      const bondPk = parsePubkey(bondMint, "bondMint");
      const payPk = parsePubkey(paymentMint, "paymentMint");
      const listing = deriveListingPda(issuerPk, bondPk);
      const escrow = getEscrow(bondPk, listing);
      const { getAssociatedTokenAddressSync } = await import("@solana/spl-token");

      const sig = await program.methods
        .purchaseBond(new BN(quantity))
        .accountsPartial({
          buyer: op.publicKey,
          issuer: issuerPk,
          bondMint: bondPk,
          paymentMint: payPk,
          listing,
          escrow,
          buyerBondAta: getAssociatedTokenAddressSync(bondPk, op.publicKey),
          buyerPaymentAta: getAssociatedTokenAddressSync(payPk, op.publicKey),
          issuerPaymentAta: getAssociatedTokenAddressSync(payPk, issuerPk),
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        })
        .rpc();

      return ok(JSON.stringify({ ok: true, signature: sig, quantity }, null, 2));
    } catch (e) {
      return fail(e);
    }
  }
);

// ---------------------------------------------------------------------------
// transferir_bono
// ---------------------------------------------------------------------------
server.tool(
  "transferir_bono",
  "Transfiere bonos del operador a otra wallet.",
  {
    bondMint: z.string().describe("Pubkey del mint del bono"),
    to: z.string().describe("Pubkey de la wallet destino"),
    amount: z.number().int().positive().describe("Número de bonos a transferir"),
  },
  async ({ bondMint, to, amount }) => {
    try {
      const connection = getConnection();
      const op = getOperatorKeypair();
      const mintPk = parsePubkey(bondMint, "bondMint");
      const toPk = parsePubkey(to, "to");
      const mintInfo = await getMint(connection, mintPk);

      const fromAta = await getOrCreateAssociatedTokenAccount(connection, op, mintPk, op.publicKey);
      const toAta = await getOrCreateAssociatedTokenAccount(connection, op, mintPk, toPk);
      const sig = await transferChecked(
        connection,
        op,
        fromAta.address,
        mintPk,
        toAta.address,
        op,
        BigInt(Math.round(amount * 10 ** mintInfo.decimals)),
        mintInfo.decimals
      );
      return ok(JSON.stringify({ ok: true, signature: sig, amount, to }, null, 2));
    } catch (e) {
      return fail(e);
    }
  }
);

// ---------------------------------------------------------------------------
// consultar_bonos_y_saldo
// ---------------------------------------------------------------------------
server.tool(
  "consultar_bonos_y_saldo",
  "Consulta los tokens (bonos/stablecoins) en posesión de una dirección y su saldo de SOL.",
  {
    address: z.string().describe("Pubkey de la wallet a consultar"),
  },
  async ({ address }) => {
    try {
      const connection = getConnection();
      const owner = parsePubkey(address, "address");
      const sol = (await connection.getBalance(owner)) / LAMPORTS_PER_SOL;
      const resp = await connection.getParsedTokenAccountsByOwner(owner, {
        programId: TOKEN_PROGRAM_ID,
      });
      const tokens = resp.value
        .map((a) => {
          const info: any = a.account.data.parsed.info;
          return {
            mint: info.mint as string,
            amount: info.tokenAmount.uiAmount as number,
            decimals: info.tokenAmount.decimals as number,
          };
        })
        .filter((t) => t.amount > 0);
      return ok(JSON.stringify({ address, sol, tokens }, null, 2));
    } catch (e) {
      return fail(e);
    }
  }
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  // No usar console.log: stdout es el canal del protocolo MCP.
  console.error("bonos-mcp en marcha (stdio)");
}

main().catch((e) => {
  console.error("Fallo al iniciar bonos-mcp:", e);
  process.exit(1);
});
