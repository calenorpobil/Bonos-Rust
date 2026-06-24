import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/components/providers";
import { Header } from "@/components/Header";
import { BalancePanel } from "@/components/BalancePanel";
import { TimeTravel } from "@/components/TimeTravel";

export const metadata: Metadata = {
  title: "Bonos sobre Solana",
  description:
    "dApp para emitir, listar, comprar y gestionar bonos de deuda tokenizados sobre Solana.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body>
        <Providers>
          <Header />
          <div className="mx-auto flex max-w-6xl gap-6 px-4 py-8">
            <main className="min-w-0 flex-1">{children}</main>
            <BalancePanel />
          </div>
          <TimeTravel />
        </Providers>
      </body>
    </html>
  );
}
