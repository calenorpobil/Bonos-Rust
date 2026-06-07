import { PublicKey } from "@solana/web3.js";
import {
  getConnection,
  loadWallet,
  loadTokenInfo,
  getTokenBalance,
  transferTokens,
  fromBaseUnits,
  toBaseUnits,
  fmt,
  PRECIO_BONO_EUROCC,
} from "./utils";

// Compra de 1 BonoDeuda por parte de adquirente1, pagando en EuroCC.
const CANTIDAD_BONOS = 1;

async function main() {
  const connection = getConnection();
  const info = loadTokenInfo();

  const euroMint = new PublicKey(info.tokens.EuroCC.mint);
  const bonoMint = new PublicKey(info.tokens.BonoDeuda.mint);
  const euroDec = info.tokens.EuroCC.decimals;
  const bonoDec = info.tokens.BonoDeuda.decimals;

  const emisorBonoDeuda = loadWallet("emisorBonoDeuda");
  const adquirente1 = loadWallet("adquirente1");

  const precioTotal = PRECIO_BONO_EUROCC * CANTIDAD_BONOS;

  console.log("\n=== Compra de bono ===");
  console.log(
    `adquirente1 compra ${CANTIDAD_BONOS} BonoDeuda por ${fmt(
      precioTotal,
      euroDec
    )} EUROCC\n`
  );

  // Verificar saldo de EuroCC del comprador
  const euroBal = await getTokenBalance(
    connection,
    euroMint,
    adquirente1.publicKey
  );
  if (euroBal < toBaseUnits(precioTotal, euroDec)) {
    throw new Error(
      `Saldo insuficiente: adquirente1 tiene ${fmt(
        fromBaseUnits(euroBal, euroDec),
        euroDec
      )} EUROCC, necesita ${fmt(precioTotal, euroDec)}.`
    );
  }

  // Transferencia 1: adquirente1 -> emisorBonoDeuda (pago en EuroCC)
  const sigPago = await transferTokens(
    connection,
    adquirente1, // paga fees y firma
    euroMint,
    adquirente1,
    emisorBonoDeuda.publicKey,
    precioTotal,
    euroDec
  );
  console.log(`  ✓ Pago EuroCC      → firma: ${sigPago}`);

  // Transferencia 2: emisorBonoDeuda -> adquirente1 (entrega del bono)
  const sigBono = await transferTokens(
    connection,
    emisorBonoDeuda, // paga fees y firma
    bonoMint,
    emisorBonoDeuda,
    adquirente1.publicKey,
    CANTIDAD_BONOS,
    bonoDec
  );
  console.log(`  ✓ Entrega BonoDeuda → firma: ${sigBono}`);

  // Nota Fase 1: son dos transferencias independientes (no atómico).
  console.log(
    "\n  ⚠  Fase 1: las dos transferencias NO son atómicas (escrow/PDA llega en Fase 2)."
  );

  // Balances resultantes del comprador
  const euroFinal = await getTokenBalance(connection, euroMint, adquirente1.publicKey);
  const bonoFinal = await getTokenBalance(connection, bonoMint, adquirente1.publicKey);
  console.log("\nadquirente1 tras la compra:");
  console.log(`  EuroCC   : ${fmt(fromBaseUnits(euroFinal, euroDec), euroDec)}`);
  console.log(`  BonoDeuda: ${fmt(fromBaseUnits(bonoFinal, bonoDec), bonoDec)}\n`);
}

main().catch((e) => {
  console.error("Error en compra:", e);
  process.exit(1);
});
