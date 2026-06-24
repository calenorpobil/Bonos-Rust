"use client";

import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { Button, Card, Field, Input, Spinner, Stat } from "@/components/ui";
import { PublicKey } from "@solana/web3.js";
import { createToken } from "@/lib/solana";
import { listTokens, saveToken, deleteToken } from "@/lib/api";
import { computeBondMetrics } from "@/lib/bonds";
import { fmt, shortAddr } from "@/lib/format";
import {
  STABLE_DECIMALS,
  BOND_DECIMALS,
  FAUCET_PUBKEY,
  FAUCET_FUND_DEFAULT,
} from "@/lib/constants";
import type { TokenDoc } from "@/lib/types";

export default function TokensPage() {
  const { connection } = useConnection();
  const wallet = useWallet();
  const [tokens, setTokens] = useState<TokenDoc[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Stablecoin
  const [scName, setScName] = useState("EuroCC");
  const [scSupply, setScSupply] = useState(1_000_000);
  const [scFaucetFund, setScFaucetFund] = useState(FAUCET_FUND_DEFAULT);

  // Bono
  const [bName, setBName] = useState("BonoDeuda 2029");
  const [bSupply, setBSupply] = useState(1000);
  const [nominal, setNominal] = useState(1000);
  const [interes, setInteres] = useState(4);
  const [duracion, setDuracion] = useState(4);
  const [prima, setPrima] = useState(7);

  const metrics = computeBondMetrics({
    nominal,
    interes,
    duracionAnios: duracion,
    supply: bSupply,
    primaReembolso: prima,
  });

  const refresh = () => listTokens().then(setTokens).catch(() => {});
  useEffect(() => {
    refresh();
  }, []);

  const ensureWallet = () => {
    if (!wallet.publicKey) throw new Error("Conecta tu wallet primero");
  };

  const onCreateStable = async () => {
    setBusy("stable");
    setMsg(null);
    try {
      ensureWallet();
      const symbol = scName.toUpperCase().slice(0, 6);
      // Si hay faucet configurado, le acuñamos saldo extra al crear la
      // stablecoin para que pueda repartirla (si no, su ATA tendría 0).
      const faucetFund =
        FAUCET_PUBKEY && scFaucetFund > 0
          ? { owner: new PublicKey(FAUCET_PUBKEY), amount: scFaucetFund }
          : undefined;
      const mint = await createToken(
        connection,
        wallet,
        STABLE_DECIMALS,
        scSupply,
        { name: scName, symbol },
        faucetFund
      );
      await saveToken({
        mint: mint.toBase58(),
        kind: "stablecoin",
        name: scName,
        symbol,
        decimals: STABLE_DECIMALS,
        supply: scSupply,
        creator: wallet.publicKey!.toBase58(),
        createdAt: new Date().toISOString(),
      });
      setMsg({ ok: true, text: `Stablecoin creada: ${mint.toBase58()}` });
      refresh();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(null);
    }
  };

  const onDelete = async (t: TokenDoc) => {
    if (
      !confirm(
        `¿Borrar "${t.name}" del catálogo?\n\nSe eliminarán también sus compras, holders y cupones registrados. El mint seguirá existiendo en devnet (no se puede borrar de la cadena).`
      )
    )
      return;
    setBusy(`del:${t.mint}`);
    setMsg(null);
    try {
      const r = await deleteToken(t.mint);
      setMsg({
        ok: true,
        text: `Borrado "${t.name}": ${r.deleted.tokens} token, ${r.deleted.purchases} compras, ${r.deleted.holders} holders, ${r.deleted.couponPayments} cupones.`,
      });
      refresh();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(null);
    }
  };

  const onCreateBond = async () => {
    setBusy("bond");
    setMsg(null);
    try {
      ensureWallet();
      const mint = await createToken(connection, wallet, BOND_DECIMALS, bSupply, {
        name: bName,
        symbol: "BONO",
      });
      await saveToken({
        mint: mint.toBase58(),
        kind: "bono",
        name: bName,
        symbol: "BONO",
        decimals: BOND_DECIMALS,
        supply: bSupply,
        creator: wallet.publicKey!.toBase58(),
        createdAt: new Date().toISOString(),
        nominal,
        interes,
        duracionAnios: duracion,
        cuponAnual: metrics.cuponAnual,
        totalCupones: metrics.totalCupones,
        fechaVencimiento: metrics.fechaVencimiento.toISOString(),
        primaReembolso: prima,
      });
      setMsg({ ok: true, text: `Bono creado: ${mint.toBase58()}` });
      refresh();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold">Creación de tokens</h1>
      {msg && (
        <p className={msg.ok ? "text-sm text-green-700" : "text-sm text-red-600"}>{msg.text}</p>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Stablecoin */}
        <Card className="space-y-4">
          <h2 className="font-semibold">Stablecoin</h2>
          <Field label="Nombre">
            <Input value={scName} onChange={(e) => setScName(e.target.value)} />
          </Field>
          <Field label="Supply inicial">
            <Input
              type="number"
              value={scSupply}
              onChange={(e) => setScSupply(Number(e.target.value))}
            />
          </Field>
          {FAUCET_PUBKEY ? (
            <Field label="Fondear faucet (cantidad)">
              <Input
                type="number"
                value={scFaucetFund}
                onChange={(e) => setScFaucetFund(Number(e.target.value))}
              />
            </Field>
          ) : (
            <p className="text-xs text-amber-600">
              NEXT_PUBLIC_FAUCET_PUBKEY no configurada: el faucet no recibirá saldo.
            </p>
          )}
          <p className="text-xs text-slate-500">Decimales: {STABLE_DECIMALS}</p>
          <Button onClick={onCreateStable} disabled={busy !== null}>
            {busy === "stable" ? <Spinner /> : "Crear stablecoin"}
          </Button>
        </Card>

        {/* Bono */}
        <Card className="space-y-4">
          <h2 className="font-semibold">Bono de deuda</h2>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Nombre">
              <Input value={bName} onChange={(e) => setBName(e.target.value)} />
            </Field>
            <Field label="Supply (nº bonos)">
              <Input type="number" value={bSupply} onChange={(e) => setBSupply(Number(e.target.value))} />
            </Field>
            <Field label="Nominal (€)">
              <Input type="number" value={nominal} onChange={(e) => setNominal(Number(e.target.value))} />
            </Field>
            <Field label="Interés (% anual)">
              <Input type="number" value={interes} onChange={(e) => setInteres(Number(e.target.value))} />
            </Field>
            <Field label="Duración (años)">
              <Input type="number" value={duracion} onChange={(e) => setDuracion(Number(e.target.value))} />
            </Field>
            <Field label="Prima reembolso (%)">
              <Input type="number" value={prima} onChange={(e) => setPrima(Number(e.target.value))} />
            </Field>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <Stat label="Cupón anual" value={`${fmt(metrics.cuponAnual)} €`} />
            <Stat label="Total cupones" value={`${fmt(metrics.totalCupones)} €`} />
            <Stat
              label="Vencimiento"
              value={metrics.fechaVencimiento.toLocaleDateString("es-ES")}
            />
          </div>

          <Button onClick={onCreateBond} disabled={busy !== null}>
            {busy === "bond" ? <Spinner /> : "Crear bono"}
          </Button>
        </Card>
      </div>

      {/* Listado de tokens */}
      <Card className="space-y-3">
        <h2 className="font-semibold">Tokens registrados</h2>
        {tokens.length === 0 && <p className="text-sm text-slate-500">Aún no hay tokens.</p>}
        <div className="divide-y">
          {tokens.map((t) => (
            <div key={t.mint} className="flex items-center justify-between gap-3 py-2 text-sm">
              <div className="min-w-0">
                <span className="font-medium">{t.name}</span>{" "}
                <span className="text-slate-400">({t.kind})</span>
                {t.kind === "bono" && (
                  <span className="text-slate-500">
                    {" "}
                    · nominal {t.nominal}€ · {t.interes}% · {t.duracionAnios}a
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <code className="text-xs text-slate-500" title={t.mint}>
                  {shortAddr(t.mint, 6)}
                </code>
                <button
                  onClick={() => onDelete(t)}
                  disabled={busy !== null}
                  className="text-xs text-red-600 hover:underline disabled:opacity-50"
                >
                  {busy === `del:${t.mint}` ? "Borrando…" : "Borrar"}
                </button>
              </div>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
