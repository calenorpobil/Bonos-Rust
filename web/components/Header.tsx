"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { WalletMultiButton } from "@solana/wallet-adapter-react-ui";

const NAV = [
  { href: "/", label: "Inicio" },
  { href: "/faucet", label: "Faucet" },
  { href: "/tokens", label: "Tokens" },
  { href: "/marketplace", label: "Marketplace" },
  { href: "/cupones", label: "Cupones" },
  { href: "/mis-bonos", label: "Mis bonos" },
];

export function Header() {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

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
