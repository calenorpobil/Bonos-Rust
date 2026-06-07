import * as anchor from "@coral-xyz/anchor";
import { Program, BN } from "@coral-xyz/anchor";
import {
  createMint,
  mintTo,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  getAccount,
} from "@solana/spl-token";
import { Keypair, PublicKey, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { assert } from "chai";

const LISTING_SEED = Buffer.from("listing");

describe("bon_program — escrow/PDA y compra atómica", () => {
  const provider = anchor.AnchorProvider.env();
  anchor.setProvider(provider);
  const program = anchor.workspace.BonProgram as Program<any>;
  const connection = provider.connection;

  // Actores
  const issuer = Keypair.generate();
  const buyer = Keypair.generate();

  // Parámetros de negocio
  const BOND_DECIMALS = 0;
  const PAY_DECIMALS = 2;
  const PRICE = new BN(1000 * 10 ** PAY_DECIMALS); // 1000 EuroCC por bono
  const LIST_QTY = new BN(100);
  const ADD_QTY = new BN(50);
  const BUY_QTY = new BN(10);

  let bondMint: PublicKey;
  let paymentMint: PublicKey;
  let listingPda: PublicKey;
  let escrow: PublicKey;
  let issuerBondAta: PublicKey;

  const airdrop = async (kp: Keypair, sol = 5) => {
    const sig = await connection.requestAirdrop(kp.publicKey, sol * LAMPORTS_PER_SOL);
    const bh = await connection.getLatestBlockhash();
    await connection.confirmTransaction({ signature: sig, ...bh }, "confirmed");
  };

  const bal = async (mint: PublicKey, owner: PublicKey): Promise<bigint> => {
    const ata = getAssociatedTokenAddressSync(mint, owner, true);
    try {
      return (await getAccount(connection, ata)).amount;
    } catch {
      return 0n;
    }
  };

  before(async () => {
    await airdrop(issuer);
    await airdrop(buyer);

    // Mints: bono (0 dec, autoridad issuer) y stablecoin (2 dec, autoridad issuer)
    bondMint = await createMint(connection, issuer, issuer.publicKey, null, BOND_DECIMALS);
    paymentMint = await createMint(connection, issuer, issuer.publicKey, null, PAY_DECIMALS);

    // ATA de bonos del emisor + acuñar supply
    const issuerBond = await getOrCreateAssociatedTokenAccount(
      connection, issuer, bondMint, issuer.publicKey
    );
    issuerBondAta = issuerBond.address;
    await mintTo(connection, issuer, bondMint, issuerBondAta, issuer, 1000);

    // ATA de stablecoin del comprador + acuñar fondos
    const buyerPay = await getOrCreateAssociatedTokenAccount(
      connection, buyer, paymentMint, buyer.publicKey
    );
    await mintTo(connection, issuer, paymentMint, buyerPay.address, issuer, 1_000_000 * 10 ** PAY_DECIMALS);

    // PDAs
    [listingPda] = PublicKey.findProgramAddressSync(
      [LISTING_SEED, issuer.publicKey.toBuffer(), bondMint.toBuffer()],
      program.programId
    );
    escrow = getAssociatedTokenAddressSync(bondMint, listingPda, true);
  });

  it("initialize_bond_listing deposita los bonos en el escrow", async () => {
    await program.methods
      .initializeBondListing(LIST_QTY, PRICE)
      .accountsPartial({
        issuer: issuer.publicKey,
        bondMint,
        paymentMint,
        issuerBondAta,
        listing: listingPda,
        escrow,
      })
      .signers([issuer])
      .rpc();

    const listing = await program.account.bondListing.fetch(listingPda);
    assert.equal(listing.available.toString(), LIST_QTY.toString());
    assert.isTrue(listing.active);
    assert.equal((await bal(bondMint, listingPda)).toString(), LIST_QTY.toString());
  });

  it("add_inventory añade un lote adicional (listado incremental)", async () => {
    await program.methods
      .addInventory(ADD_QTY)
      .accountsPartial({ issuer: issuer.publicKey, bondMint, listing: listingPda, issuerBondAta, escrow })
      .signers([issuer])
      .rpc();

    const listing = await program.account.bondListing.fetch(listingPda);
    assert.equal(listing.available.toString(), LIST_QTY.add(ADD_QTY).toString());
  });

  it("update_price solo lo permite el emisor", async () => {
    const NEW = new BN(1100 * 10 ** PAY_DECIMALS);
    await program.methods
      .updatePrice(NEW)
      .accountsPartial({ issuer: issuer.publicKey, listing: listingPda })
      .signers([issuer])
      .rpc();
    let listing = await program.account.bondListing.fetch(listingPda);
    assert.equal(listing.pricePerBond.toString(), NEW.toString());

    // Un tercero no puede actualizar
    let failed = false;
    try {
      await program.methods
        .updatePrice(PRICE)
        .accountsPartial({ issuer: buyer.publicKey, listing: listingPda })
        .signers([buyer])
        .rpc();
    } catch {
      failed = true;
    }
    assert.isTrue(failed, "un no-emisor no debería poder actualizar el precio");

    // Volver al precio original para la prueba de compra
    await program.methods
      .updatePrice(PRICE)
      .accountsPartial({ issuer: issuer.publicKey, listing: listingPda })
      .signers([issuer])
      .rpc();
  });

  it("purchase_bond ejecuta atómicamente las dos transferencias", async () => {
    const buyerBond = getAssociatedTokenAddressSync(bondMint, buyer.publicKey, true);
    const buyerPay = getAssociatedTokenAddressSync(paymentMint, buyer.publicKey, true);
    const issuerPay = getAssociatedTokenAddressSync(paymentMint, issuer.publicKey, true);

    const buyerPayBefore = await bal(paymentMint, buyer.publicKey);
    const availBefore = (await program.account.bondListing.fetch(listingPda)).available;

    await program.methods
      .purchaseBond(BUY_QTY)
      .accountsPartial({
        buyer: buyer.publicKey,
        issuer: issuer.publicKey,
        bondMint,
        paymentMint,
        listing: listingPda,
        escrow,
        buyerBondAta: buyerBond,
        buyerPaymentAta: buyerPay,
        issuerPaymentAta: issuerPay,
      })
      .signers([buyer])
      .rpc();

    const total = BigInt(PRICE.mul(BUY_QTY).toString());
    assert.equal((await bal(bondMint, buyer.publicKey)).toString(), BUY_QTY.toString());
    assert.equal((await bal(paymentMint, buyer.publicKey)).toString(), (buyerPayBefore - total).toString());
    assert.equal((await bal(paymentMint, issuer.publicKey)).toString(), total.toString());

    const listing = await program.account.bondListing.fetch(listingPda);
    assert.equal(listing.available.toString(), availBefore.sub(BUY_QTY).toString());
  });

  it("purchase_bond falla si se pide más stock del disponible", async () => {
    const listing = await program.account.bondListing.fetch(listingPda);
    const tooMany = listing.available.add(new BN(1));
    const buyerBond = getAssociatedTokenAddressSync(bondMint, buyer.publicKey, true);
    const buyerPay = getAssociatedTokenAddressSync(paymentMint, buyer.publicKey, true);
    const issuerPay = getAssociatedTokenAddressSync(paymentMint, issuer.publicKey, true);

    let failed = false;
    try {
      await program.methods
        .purchaseBond(tooMany)
        .accountsPartial({
          buyer: buyer.publicKey, issuer: issuer.publicKey, bondMint, paymentMint,
          listing: listingPda, escrow, buyerBondAta: buyerBond,
          buyerPaymentAta: buyerPay, issuerPaymentAta: issuerPay,
        })
        .signers([buyer])
        .rpc();
    } catch {
      failed = true;
    }
    assert.isTrue(failed, "comprar más del stock debería revertir");
  });

  it("cancel_listing devuelve los bonos restantes al emisor", async () => {
    const issuerBondBefore = await bal(bondMint, issuer.publicKey);
    const remaining = (await program.account.bondListing.fetch(listingPda)).available;

    await program.methods
      .cancelListing()
      .accountsPartial({ issuer: issuer.publicKey, bondMint, listing: listingPda, escrow, issuerBondAta })
      .signers([issuer])
      .rpc();

    const after = await bal(bondMint, issuer.publicKey);
    assert.equal(after.toString(), (issuerBondBefore + BigInt(remaining.toString())).toString());

    // La cuenta de listado se ha cerrado
    const acc = await connection.getAccountInfo(listingPda);
    assert.isNull(acc, "el listado debería estar cerrado");
  });
});
