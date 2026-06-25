"use client";

import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { getSolBalance, getTokenBalances, type OwnedTokenBalance } from "@/lib/solana";
import { listTokens } from "@/lib/api";
import { fmt, shortAddr } from "@/lib/format";

export function BalancePanel() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const [sol, setSol] = useState<number | null>(null);
  const [stables, setStables] = useState<OwnedTokenBalance[] | null>(null);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  useEffect(() => {
    let active = true;
    if (!publicKey) {
      setSol(null);
      setStables(null);
      return;
    }
    const load = async () => {
      const b = await getSolBalance(connection, publicKey);
      if (active) setSol(b);
      try {
        const tokens = await listTokens();
        const stablecoins = tokens.filter((t) => t.kind === "stablecoin");
        const balances = await getTokenBalances(connection, publicKey, stablecoins);
        if (active) setStables(balances);
      } catch {
        if (active) setStables([]);
      }
    };
    load();
    const id = setInterval(load, 8000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [connection, publicKey]);

  // Solo las stablecoins con saldo positivo (las que realmente "tiene").
  const ownedStables = (stables || []).filter((s) => s.amount > 0);

  return (
    <aside className="flex w-48 shrink-0 flex-col gap-2">
      {!mounted || !publicKey ? null : (
        <>
      <div className="rounded-md border border-slate-200 bg-white/90 px-3 py-2 text-right shadow-sm backdrop-blur">
        <div className="text-xs text-slate-500">{shortAddr(publicKey.toBase58())}</div>
        <div className="text-sm font-semibold">
          {sol === null ? "…" : `${fmt(sol, 4)} SOL`}
        </div>
      </div>
      {ownedStables.map((s) => (
        <span
          key={s.mint}
          title={s.name}
          className="rounded-md bg-emerald-50 px-3 py-1.5 text-right text-xs font-semibold text-emerald-700 shadow-sm"
        >
          {fmt(s.amount, s.decimals)} {s.symbol}
        </span>
      ))}
        </>
      )}
    </aside>
  );
}
