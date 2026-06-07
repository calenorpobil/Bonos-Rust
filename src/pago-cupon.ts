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
  NOMINAL,
  CUPON_RATE,
} from "./utils";

// Pago del cupón anual (4 % del nominal) en EuroCC a cada tenedor de BonoDeuda.
const CUPON_POR_BONO = NOMINAL * CUPON_RATE; // 1000 * 0,04 = 40

async function main() {
  const connection = getConnection();
  const info = loadTokenInfo();

  const euroMint = new PublicKey(info.tokens.EuroCC.mint);
  const bonoMint = new PublicKey(info.tokens.BonoDeuda.mint);
  const euroDec = info.tokens.EuroCC.decimals;
  const bonoDec = info.tokens.BonoDeuda.decimals;

  const emisorEuroCC = loadWallet("emisorEuroCC");

  console.log("\n=== Pago de cupones ===");
  console.log(
    `Nominal: ${fmt(NOMINAL, euroDec)} · Cupón: ${CUPON_RATE * 100}% · ` +
      `Cupón por bono: ${fmt(CUPON_POR_BONO, euroDec)} EUROCC\n`
  );

  // Tenedores candidatos = adquirentes (el emisor no cobra cupón)
  const tenedores = ["adquirente1", "adquirente2"];

  // Determinar bonos por tenedor e importe del cupón
  const pagos: { actor: string; owner: PublicKey; bonos: number; importe: number }[] =
    [];
  for (const actor of tenedores) {
    const owner = new PublicKey(info.wallets[actor]);
    const bal = await getTokenBalance(connection, bonoMint, owner);
    const bonos = Number(fromBaseUnits(bal, bonoDec));
    if (bonos > 0) {
      pagos.push({ actor, owner, bonos, importe: bonos * CUPON_POR_BONO });
    }
  }

  if (pagos.length === 0) {
    console.log("  No hay tenedores de BonoDeuda. Nada que pagar.\n");
    return;
  }

  const total = pagos.reduce((acc, p) => acc + p.importe, 0);
  console.log(`Total a pagar: ${fmt(total, euroDec)} EUROCC`);

  // Verificar saldo del emisorEuroCC
  const saldoEmisor = await getTokenBalance(
    connection,
    euroMint,
    emisorEuroCC.publicKey
  );
  if (saldoEmisor < toBaseUnits(total, euroDec)) {
    throw new Error(
      `emisorEuroCC no tiene saldo suficiente: ${fmt(
        fromBaseUnits(saldoEmisor, euroDec),
        euroDec
      )} EUROCC, necesita ${fmt(total, euroDec)}.`
    );
  }

  // Pagar a cada tenedor
  console.log("\nDesglose:");
  for (const p of pagos) {
    const sig = await transferTokens(
      connection,
      emisorEuroCC,
      euroMint,
      emisorEuroCC,
      p.owner,
      p.importe,
      euroDec
    );
    console.log(
      `  ${p.actor.padEnd(12)} ${p.bonos} bono(s) → ${fmt(
        p.importe,
        euroDec
      )} EUROCC  (firma: ${sig})`
    );
  }
  console.log("\n  ✓ Cupones pagados.\n");
}

main().catch((e) => {
  console.error("Error en pago-cupon:", e);
  process.exit(1);
});
