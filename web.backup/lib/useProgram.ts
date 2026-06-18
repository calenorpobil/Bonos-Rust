"use client";
// Hook que instancia el programa Anchor a partir de la conexión y el wallet
// conectado. Devuelve `null` mientras no haya wallet.
import { useMemo } from "react";
import { useConnection, useAnchorWallet } from "@solana/wallet-adapter-react";
import { Program, Idl } from "@coral-xyz/anchor";
import { getProgram } from "./anchor";

export function useProgram(): Program<Idl> | null {
  const { connection } = useConnection();
  const wallet = useAnchorWallet();
  return useMemo(() => {
    if (!wallet) return null;
    return getProgram(connection, wallet);
  }, [connection, wallet]);
}
