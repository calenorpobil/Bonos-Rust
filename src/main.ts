import { createMint, mintTo } from "@solana/spl-token";
import {
  getConnection,
  loadOrCreateWallet,
  saveTokenInfo,
  getOrCreateATA,
  transferTokens,
  airdropSol,
  toBaseUnits,
  fmt,
  EUROCC,
  BONO,
  EUROCC_INICIAL_ADQUIRENTE,
  TokenInfo,
} from "./utils";

async function main() {
  const connection = getConnection();

  console.log("=== Fase 1 · Configuración inicial (main) ===\n");

  // 1) Crear/cargar las 4 wallets
  const emisorEuroCC = loadOrCreateWallet("emisorEuroCC");
  const emisorBonoDeuda = loadOrCreateWallet("emisorBonoDeuda");
  const adquirente1 = loadOrCreateWallet("adquirente1");
  const adquirente2 = loadOrCreateWallet("adquirente2");
  console.log("Wallets:");
  console.log("  emisorEuroCC    :", emisorEuroCC.publicKey.toBase58());
  console.log("  emisorBonoDeuda :", emisorBonoDeuda.publicKey.toBase58());
  console.log("  adquirente1     :", adquirente1.publicKey.toBase58());
  console.log("  adquirente2     :", adquirente2.publicKey.toBase58());

  // 2) Airdrop de SOL a todas las cuentas (pagan fees / firman)
  console.log("\nAirdrop de SOL (2 SOL a cada cuenta)...");
  for (const w of [emisorEuroCC, emisorBonoDeuda, adquirente1, adquirente2]) {
    await airdropSol(connection, w.publicKey, 2);
  }
  console.log("  ✓ Airdrops confirmados");

  // 3) Crear mint EuroCC (autoridad: emisorEuroCC, 2 decimales)
  console.log("\nCreando mint EuroCC...");
  const euroMint = await createMint(
    connection,
    emisorEuroCC,
    emisorEuroCC.publicKey,
    null,
    EUROCC.decimals
  );
  console.log("  EuroCC mint:", euroMint.toBase58());

  // 4) Acuñar supply inicial de EuroCC a la ATA del emisorEuroCC
  const euroEmisorATA = await getOrCreateATA(
    connection,
    emisorEuroCC,
    euroMint,
    emisorEuroCC.publicKey
  );
  await mintTo(
    connection,
    emisorEuroCC,
    euroMint,
    euroEmisorATA.address,
    emisorEuroCC,
    toBaseUnits(EUROCC.supply, EUROCC.decimals)
  );
  console.log(
    `  ✓ Acuñados ${fmt(EUROCC.supply, EUROCC.decimals)} EUROCC a emisorEuroCC`
  );

  // 5) Distribuir EuroCC a los adquirentes
  console.log("\nDistribuyendo EuroCC a los adquirentes...");
  for (const adq of [adquirente1, adquirente2]) {
    await transferTokens(
      connection,
      emisorEuroCC,
      euroMint,
      emisorEuroCC,
      adq.publicKey,
      EUROCC_INICIAL_ADQUIRENTE,
      EUROCC.decimals
    );
  }
  console.log(
    `  ✓ ${fmt(EUROCC_INICIAL_ADQUIRENTE, EUROCC.decimals)} EUROCC a cada adquirente`
  );

  // 6) Crear mint BonoDeuda (autoridad: emisorBonoDeuda, 0 decimales)
  console.log("\nCreando mint BonoDeuda...");
  const bonoMint = await createMint(
    connection,
    emisorBonoDeuda,
    emisorBonoDeuda.publicKey,
    null,
    BONO.decimals
  );
  console.log("  BonoDeuda mint:", bonoMint.toBase58());

  // 7) Acuñar supply de BonoDeuda a la ATA del emisorBonoDeuda
  const bonoEmisorATA = await getOrCreateATA(
    connection,
    emisorBonoDeuda,
    bonoMint,
    emisorBonoDeuda.publicKey
  );
  await mintTo(
    connection,
    emisorBonoDeuda,
    bonoMint,
    bonoEmisorATA.address,
    emisorBonoDeuda,
    toBaseUnits(BONO.supply, BONO.decimals)
  );
  console.log(
    `  ✓ Acuñados ${fmt(BONO.supply, BONO.decimals)} BONO a emisorBonoDeuda`
  );

  // 8) Guardar token-info.json
  const info: TokenInfo = {
    wallets: {
      emisorEuroCC: emisorEuroCC.publicKey.toBase58(),
      emisorBonoDeuda: emisorBonoDeuda.publicKey.toBase58(),
      adquirente1: adquirente1.publicKey.toBase58(),
      adquirente2: adquirente2.publicKey.toBase58(),
    },
    tokens: {
      EuroCC: { mint: euroMint.toBase58(), decimals: EUROCC.decimals },
      BonoDeuda: { mint: bonoMint.toBase58(), decimals: BONO.decimals },
    },
  };
  saveTokenInfo(info);

  console.log("\n=== Configuración completada ✓ ===");
  console.log("  token-info.json guardado.");
  console.log("  Ejecuta 'npm run balance' para ver el estado.");
}

main().catch((e) => {
  console.error("Error en main:", e);
  process.exit(1);
});
