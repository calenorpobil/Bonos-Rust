import type { Metadata } from "next";
import "./globals.css";
import { Providers } from "@/components/providers";
import { Header } from "@/components/Header";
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
          <main className="mx-auto max-w-6xl px-4 py-8">{children}</main>
          <TimeTravel />
        </Providers>
      </body>
    </html>
  );
}
