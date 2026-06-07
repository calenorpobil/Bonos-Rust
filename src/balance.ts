import { PublicKey, LAMPORTS_PER_SOL } from "@solana/web3.js";
import {
  getConnection,
  loadTokenInfo,
  getTokenBalance,
  fromBaseUnits,
  fmt,
  ACTORS,
} from "./utils";

async function main() {
  const connection = getConnection();
  const info = loadTokenInfo();

  const euroMint = new PublicKey(info.tokens.EuroCC.mint);
  const bonoMint = new PublicKey(info.tokens.BonoDeuda.mint);
  const euroDec = info.tokens.EuroCC.decimals;
  const bonoDec = info.tokens.BonoDeuda.decimals;

  console.log("\n=== Balances ===\n");
  console.log(
    "Actor".padEnd(18) +
      "EuroCC".padStart(20) +
      "BonoDeuda".padStart(14) +
      "SOL".padStart(12)
  );
  console.log("-".repeat(64));

  for (const actor of ACTORS) {
    const owner = new PublicKey(info.wallets[actor]);

    const euroBal = await getTokenBalance(connection, euroMint, owner);
    const bonoBal = await getTokenBalance(connection, bonoMint, owner);
    const lamports = await connection.getBalance(owner);

    console.log(
      actor.padEnd(18) +
        fmt(fromBaseUnits(euroBal, euroDec), euroDec).padStart(20) +
        fmt(fromBaseUnits(bonoBal, bonoDec), bonoDec).padStart(14) +
        fmt(lamports / LAMPORTS_PER_SOL, 4).padStart(12)
    );
  }
  console.log("");
}

main().catch((e) => {
  console.error("Error en balance:", e);
  process.exit(1);
});
