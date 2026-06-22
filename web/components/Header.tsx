"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";
import { getSolBalance, getTokenBalances, type OwnedTokenBalance } from "@/lib/solana";
import { listTokens } from "@/lib/api";
import { fmt, shortAddr } from "@/lib/format";

const NAV = [
  { href: "/", label: "Inicio" },
  { href: "/faucet", label: "Faucet" },
  { href: "/tokens", label: "Tokens" },
  { href: "/marketplace", label: "Marketplace" },
  { href: "/cupones", label: "Cupones" },
  { href: "/mis-bonos", label: "Mis bonos" },
];

export function Header() {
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
    <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-3">
        <Link href="/" className="text-lg font-bold text-brand">
          Bonos<span className="text-slate-900">·Solana</span>
        </Link>
        <nav className="flex flex-wrap gap-1 text-sm">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              className="rounded-md px-3 py-1.5 text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <div className="ml-auto flex items-center gap-3">
          {mounted && publicKey && (
            <div className="hidden items-center gap-2 sm:flex">
              {ownedStables.map((s) => (
                <span
                  key={s.mint}
                  title={s.name}
                  className="rounded-md bg-emerald-50 px-2 py-1 text-xs font-semibold text-emerald-700"
                >
                  {fmt(s.amount, s.decimals)} {s.symbol}
                </span>
              ))}
              <div className="text-right">
                <div className="text-xs text-slate-500">{shortAddr(publicKey.toBase58())}</div>
                <div className="text-sm font-semibold">
                  {sol === null ? "…" : `${fmt(sol, 4)} SOL`}
                </div>
              </div>
            </div>
          )}
          {mounted ? (
            <WalletMultiButton />
          ) : (
            <div className="h-[48px] w-[160px] rounded-md bg-slate-100" />
          )}
        </div>
      </div>
    </header>
  );
}
