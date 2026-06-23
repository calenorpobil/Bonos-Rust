"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey } from "@solana/web3.js";
import { BN } from "@coral-xyz/anchor";
import { Button, Card, Field, Input, Spinner, Stat, Badge } from "@/components/ui";
import { useProgram } from "@/lib/useProgram";
import {
  fetchAllListings,
  fetchListingByBond,
  initializeListing,
  addInventory,
  purchaseBond,
  updatePrice,
  cancelListing,
  ListingView,
} from "@/lib/anchor";
import { getTokenBalance } from "@/lib/solana";
import { listTokens, savePurchase } from "@/lib/api";
import { fmt, fromBaseUnits, shortAddr, toBN } from "@/lib/format";
import { useSimulatedNow } from "@/lib/clock";
import type { TokenDoc } from "@/lib/types";

export default function MarketplacePage() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const program = useProgram();

  const [tokens, setTokens] = useState<TokenDoc[]>([]);
  const [listings, setListings] = useState<ListingView[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const tokenByMint = useMemo(() => {
    const m = new Map<string, TokenDoc>();
    tokens.forEach((t) => m.set(t.mint, t));
    return m;
  }, [tokens]);

  const bonds = tokens.filter((t) => t.kind === "bono");
  const stablecoins = tokens.filter((t) => t.kind === "stablecoin");

  const refresh = useCallback(async () => {
    try {
      const tk = await listTokens();
      setTokens(tk);
      const bonds = tk
        .filter((t) => t.kind === "bono")
        .map((t) => ({ mint: t.mint, issuer: t.creator }));
      const ls = program ? await fetchAllListings(program, bonds) : [];
      setListings(ls);
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    }
  }, [program]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const paymentDecimals = (mint: string) => tokenByMint.get(mint)?.decimals ?? 2;

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold">Marketplace</h1>
      {msg && (
        <p className={msg.ok ? "text-sm text-green-700" : "text-sm text-red-600"}>{msg.text}</p>
      )}

      <CreateListing
        program={program}
        bonds={bonds}
        stablecoins={stablecoins}
        wallet={wallet}
        connection={connection}
        busy={busy}
        setBusy={setBusy}
        setMsg={setMsg}
        onDone={refresh}
      />

      <section className="space-y-4">
        <h2 className="font-semibold">Listados disponibles</h2>
        {listings.length === 0 && (
          <p className="text-sm text-slate-500">No hay listados todavía.</p>
        )}
        <div className="grid gap-4 md:grid-cols-2">
          {listings.map((l) => (
            <ListingCard
              key={l.address}
              listing={l}
              bondMeta={tokenByMint.get(l.bondMint.toBase58())}
              paymentMeta={tokenByMint.get(l.paymentMint.toBase58())}
              paymentDecimals={paymentDecimals(l.paymentMint.toBase58())}
              isIssuer={wallet.publicKey?.equals(l.issuer) ?? false}
              connection={connection}
              wallet={wallet}
              program={program}
              busy={busy}
              setBusy={setBusy}
              setMsg={setMsg}
              onDone={refresh}
            />
          ))}
        </div>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Crear listado (solo emisor del bono)
// ---------------------------------------------------------------------------
function CreateListing({ program, bonds, stablecoins, wallet, connection, busy, setBusy, setMsg, onDone }: any) {
  const [bondMint, setBondMint] = useState("");
  const [paymentMint, setPaymentMint] = useState("");
  const [qty, setQty] = useState(100);
  const [price, setPrice] = useState(1000);

  const onCreate = async () => {
    setBusy("create");
    setMsg(null);
    try {
      if (!program || !wallet.publicKey) throw new Error("Conecta tu wallet");
      if (!bondMint || !paymentMint) throw new Error("Selecciona bono y stablecoin");
      if (qty <= 0) throw new Error("La cantidad debe ser mayor que cero");
      const pay = stablecoins.find((s: TokenDoc) => s.mint === paymentMint);
      const bond = bonds.find((b: TokenDoc) => b.mint === bondMint);
      const issuer = wallet.publicKey;
      const mint = new PublicKey(bondMint);
      const priceBn = toBN(price, pay?.decimals ?? 2);

      // Solo el emisor (propietario) del bono puede listarlo: el escrow se
      // financia desde su ATA, así que listar un bono ajeno revertiría en
      // cadena. Lo cortamos antes de construir la transacción.
      if (bond && bond.creator !== issuer.toBase58()) {
        throw new Error("No eres el propietario de este bono: no puedes listarlo");
      }

      // El listado deposita `qty` bonos en el escrow desde la ATA de la wallet.
      // Sin saldo suficiente la transacción revertiría; lo validamos antes.
      const bondDecimals = bond?.decimals ?? 0;
      const bondBal = await getTokenBalance(connection, mint, issuer);
      if (fromBaseUnits(bondBal, bondDecimals) < qty) {
        throw new Error(
          `Saldo de bonos insuficiente: tienes ${fromBaseUnits(bondBal, bondDecimals)} y quieres listar ${qty}`
        );
      }

      // El programa usa `init` para la PDA del listado, así que re-inicializar
      // un listado existente falla ("account already in use"). Si ya existe
      // (activo, o agotado sin cancelar), añadimos inventario en su lugar.
      const existing = await fetchListingByBond(program, issuer, mint);
      if (existing) {
        // La stablecoin de pago queda fijada al inicializar el listado y NO se
        // puede cambiar. Si seleccionas otra, el precio y el inventario que se
        // añadirían no corresponderían a la moneda real del listado: lo
        // rechazamos antes de mandar ninguna transacción.
        if (existing.paymentMint.toBase58() !== paymentMint) {
          const cur = stablecoins.find(
            (s: TokenDoc) => s.mint === existing.paymentMint.toBase58()
          );
          throw new Error(
            `Este bono ya está listado con la stablecoin ${cur?.name ?? shortAddr(existing.paymentMint.toBase58())}. ` +
              `Selecciona esa misma para añadir inventario o actualizar el precio.`
          );
        }
        await addInventory(program, issuer, mint, new BN(qty));
        // `add_inventory` no toca el precio: si difiere, lo actualizamos para
        // reflejar lo introducido.
        let extra = "";
        if (!existing.pricePerBond.eq(priceBn)) {
          await updatePrice(program, issuer, mint, priceBn);
          extra = " Precio actualizado.";
        }
        setMsg({
          ok: true,
          text: `Ya existía un listado para este bono: se añadieron ${qty} bonos al inventario.${extra}`,
        });
      } else {
        await initializeListing(program, issuer, {
          bondMint: mint,
          paymentMint: new PublicKey(paymentMint),
          quantity: new BN(qty),
          pricePerBond: priceBn,
        });
        setMsg({ ok: true, text: "Listado creado y bonos depositados en escrow." });
      }
      onDone();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="space-y-4">
      <h2 className="font-semibold">Listar bonos (emisor)</h2>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Bono">
          <select
            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            value={bondMint}
            onChange={(e) => setBondMint(e.target.value)}
          >
            <option value="">—</option>
            {bonds.map((b: TokenDoc) => (
              <option key={b.mint} value={b.mint}>
                {b.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Stablecoin de pago">
          <select
            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            value={paymentMint}
            onChange={(e) => setPaymentMint(e.target.value)}
          >
            <option value="">—</option>
            {stablecoins.map((s: TokenDoc) => (
              <option key={s.mint} value={s.mint}>
                {s.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Cantidad (lote)">
          <Input type="number" value={qty} onChange={(e) => setQty(Number(e.target.value))} />
        </Field>
        <Field label="Precio por bono">
          <Input type="number" value={price} onChange={(e) => setPrice(Number(e.target.value))} />
        </Field>
      </div>
      <Button onClick={onCreate} disabled={busy !== null}>
        {busy === "create" ? <Spinner /> : "Crear listado"}
      </Button>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Tarjeta de listado (compra + gestión del emisor)
// ---------------------------------------------------------------------------
function ListingCard({
  listing,
  bondMeta,
  paymentMeta,
  paymentDecimals,
  isIssuer,
  connection,
  wallet,
  program,
  busy,
  setBusy,
  setMsg,
  onDone,
}: any) {
  const l: ListingView = listing;
  const available = Number(l.available.toString());
  const priceLegible = fromBaseUnits(l.pricePerBond, paymentDecimals);

  // Un bono vencido (fecha simulada ≥ vencimiento) ya devolvió nominal + prima
  // en su último cupón: está muerto y no debe poder comprarse. Comprar a mitad
  // de vida sí se permite (los bonos nuevos cobran los cupones futuros).
  const now = useSimulatedNow();
  const matured = bondMeta?.fechaVencimiento
    ? now.getTime() >= new Date(bondMeta.fechaVencimiento).getTime()
    : false;

  const [buyQty, setBuyQty] = useState(1);
  const [newPrice, setNewPrice] = useState(priceLegible);
  const [addQty, setAddQty] = useState(50);

  const onBuy = async () => {
    setBusy(l.address + ":buy");
    setMsg(null);
    try {
      if (!program || !wallet.publicKey) throw new Error("Conecta tu wallet");
      if (!l.active) throw new Error("Listado inactivo");
      if (matured) throw new Error("Este bono ha vencido: ya no se puede comprar");
      if (buyQty <= 0 || buyQty > available) throw new Error("Cantidad fuera de stock");

      // Validación previa de saldo de stablecoin.
      const total = priceLegible * buyQty;
      const bal = await getTokenBalance(connection, l.paymentMint, wallet.publicKey);
      if (fromBaseUnits(bal, paymentDecimals) < total) {
        throw new Error("Saldo de stablecoin insuficiente");
      }

      const sig = await purchaseBond(program, wallet.publicKey, {
        issuer: l.issuer,
        bondMint: l.bondMint,
        paymentMint: l.paymentMint,
        quantity: new BN(buyQty),
      });

      await savePurchase({
        buyer: wallet.publicKey.toBase58(),
        issuer: l.issuer.toBase58(),
        bondMint: l.bondMint.toBase58(),
        paymentMint: l.paymentMint.toBase58(),
        quantity: buyQty,
        pricePerBond: priceLegible,
        totalPaid: total,
        signature: sig,
        createdAt: new Date().toISOString(),
      });
      setMsg({ ok: true, text: `Compra atómica realizada (${shortAddr(sig)})` });
      onDone();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(null);
    }
  };

  const manage = async (action: "add" | "price" | "cancel") => {
    setBusy(l.address + ":" + action);
    setMsg(null);
    try {
      if (!program || !wallet.publicKey) throw new Error("Conecta tu wallet");
      if (action === "add") {
        await addInventory(program, wallet.publicKey, l.bondMint, new BN(addQty));
      } else if (action === "price") {
        await updatePrice(program, wallet.publicKey, l.bondMint, toBN(newPrice, paymentDecimals));
      } else {
        await cancelListing(program, wallet.publicKey, l.bondMint);
      }
      setMsg({ ok: true, text: "Operación completada." });
      onDone();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="font-semibold">{bondMeta?.name || shortAddr(l.bondMint.toBase58())}</h3>
        {matured ? (
          <Badge color="red">Vencido</Badge>
        ) : l.active ? (
          <Badge color="green">Activo</Badge>
        ) : (
          <Badge color="red">Inactivo</Badge>
        )}
      </div>
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Disponible" value={available} />
        <Stat label="Precio/bono" value={`${fmt(priceLegible)} ${paymentMeta?.symbol || ""}`} />
        <Stat label="Emisor" value={shortAddr(l.issuer.toBase58())} />
      </div>

      {!isIssuer ? (
        matured ? (
          <p className="text-sm text-red-600">
            Bono vencido: ya no admite compras (devolvió nominal + prima en su
            último cupón).
          </p>
        ) : (
          <div className="flex items-end gap-2">
            <Field label="Cantidad">
              <Input
                type="number"
                min={1}
                max={available}
                value={buyQty}
                onChange={(e) => setBuyQty(Number(e.target.value))}
              />
            </Field>
            <Button onClick={onBuy} disabled={busy !== null || !l.active}>
              {busy === l.address + ":buy" ? <Spinner /> : "Comprar"}
            </Button>
          </div>
        )
      ) : (
        <div className="space-y-2 rounded-lg bg-slate-50 p-3">
          <p className="text-xs font-medium text-slate-500">Gestión del emisor</p>
          <div className="flex items-end gap-2">
            <Field label="Añadir lote">
              <Input type="number" value={addQty} onChange={(e) => setAddQty(Number(e.target.value))} />
            </Field>
            <Button variant="outline" onClick={() => manage("add")} disabled={busy !== null}>
              {busy === l.address + ":add" ? <Spinner /> : "Añadir"}
            </Button>
          </div>
          <div className="flex items-end gap-2">
            <Field label="Nuevo precio">
              <Input
                type="number"
                value={newPrice}
                onChange={(e) => setNewPrice(Number(e.target.value))}
              />
            </Field>
            <Button variant="outline" onClick={() => manage("price")} disabled={busy !== null}>
              {busy === l.address + ":price" ? <Spinner /> : "Actualizar"}
            </Button>
            <Button variant="danger" onClick={() => manage("cancel")} disabled={busy !== null}>
              {busy === l.address + ":cancel" ? <Spinner /> : "Cancelar"}
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}
