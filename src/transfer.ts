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
} from "./utils";

// Transferencia de 1 BonoDeuda de adquirente1 a adquirente2.
const CANTIDAD_BONOS = 1;

async function main() {
  const connection = getConnection();
  const info = loadTokenInfo();

  const bonoMint = new PublicKey(info.tokens.BonoDeuda.mint);
  const bonoDec = info.tokens.BonoDeuda.decimals;

  const adquirente1 = loadWallet("adquirente1");
  const adquirente2 = loadWallet("adquirente2");

  console.log("\n=== Transferencia de bono ===");
  console.log(`adquirente1 → adquirente2 : ${CANTIDAD_BONOS} BonoDeuda\n`);

  // Verificar saldo de bonos del origen
  const bonoOrigen = await getTokenBalance(
    connection,
    bonoMint,
    adquirente1.publicKey
  );
  if (bonoOrigen < toBaseUnits(CANTIDAD_BONOS, bonoDec)) {
    throw new Error(
      `Saldo insuficiente: adquirente1 tiene ${fmt(
        fromBaseUnits(bonoOrigen, bonoDec),
        bonoDec
      )} BonoDeuda, necesita ${CANTIDAD_BONOS}.`
    );
  }

  // Transferencia (transferTokens crea la ATA de destino si no existe)
  const sig = await transferTokens(
    connection,
    adquirente1,
    bonoMint,
    adquirente1,
    adquirente2.publicKey,
    CANTIDAD_BONOS,
    bonoDec
  );
  console.log(`  ✓ Transferencia → firma: ${sig}`);

  const bal1 = await getTokenBalance(connection, bonoMint, adquirente1.publicKey);
  const bal2 = await getTokenBalance(connection, bonoMint, adquirente2.publicKey);
  console.log("\nBalances BonoDeuda:");
  console.log(`  adquirente1: ${fmt(fromBaseUnits(bal1, bonoDec), bonoDec)}`);
  console.log(`  adquirente2: ${fmt(fromBaseUnits(bal2, bonoDec), bonoDec)}\n`);
}

main().catch((e) => {
  console.error("Error en transfer:", e);
  process.exit(1);
});
