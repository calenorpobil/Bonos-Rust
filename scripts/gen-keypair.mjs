// Genera una Keypair de Solana y la imprime como array JSON de bytes,
// listo para pegar en FAUCET_SECRET_KEY o MCP_SECRET_KEY.
//
//   node scripts/gen-keypair.mjs
//
// (Equivalente a `solana-keygen new --no-bip39-passphrase -o file.json`,
//  pero sin necesidad de la CLI de Solana.)
import { Keypair } from "@solana/web3.js";

const kp = Keypair.generate();
console.log("Pubkey :", kp.publicKey.toBase58());
console.log("Secret :", JSON.stringify(Array.from(kp.secretKey)));
console.log("\nRecuerda fondear esta cuenta (faucet/airdrop + stablecoins) si la usas como faucet.");
