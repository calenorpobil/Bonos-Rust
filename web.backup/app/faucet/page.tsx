"use client";

import { useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { Button, Card, Field, Input, Spinner } from "@/components/ui";
import { requestFaucet, listTokens } from "@/lib/api";
import type { TokenDoc } from "@/lib/types";
import { shortAddr } from "@/lib/format";

export default function FaucetPage() {
  const { publicKey } = useWallet();
  const [address, setAddress] = useState("");
  const [stablecoins, setStablecoins] = useState<TokenDoc[]>([]);
  const [paymentMint, setPaymentMint] = useState("");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    if (publicKey) setAddress(publicKey.toBase58());
  }, [publicKey]);

  useEffect(() => {
    listTokens()
      .then((t) => setStablecoins(t.filter((x) => x.kind === "stablecoin")))
      .catch(() => {});
  }, []);

  const onRequest = async () => {
    setLoading(true);
    setMsg(null);
    try {
      const res = await requestFaucet(address, paymentMint || undefined);
      setMsg({
        ok: true,
        text: `SOL enviado (${shortAddr(res.solSignature)})${
          res.tokenSignature ? ` · stablecoin enviada (${shortAddr(res.tokenSignature)})` : ""
        }`,
      });
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-xl space-y-6">
      <h1 className="text-2xl font-bold">Faucet</h1>
      <p className="text-slate-600">
        Entrega SOL y, opcionalmente, una stablecoin de prueba a la dirección indicada.
      </p>

      <Card className="space-y-4">
        <Field label="Dirección destino">
          <Input
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="Pubkey base58"
          />
        </Field>

        <Field label="Stablecoin (opcional)">
          <select
            className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
            value={paymentMint}
            onChange={(e) => setPaymentMint(e.target.value)}
          >
            <option value="">Solo SOL</option>
            {stablecoins.map((s) => (
              <option key={s.mint} value={s.mint}>
                {s.name} ({shortAddr(s.mint)})
              </option>
            ))}
          </select>
        </Field>

        <Button onClick={onRequest} disabled={loading || !address}>
          {loading ? <Spinner /> : "Solicitar"}
        </Button>

        {msg && (
          <p className={msg.ok ? "text-sm text-green-700" : "text-sm text-red-600"}>{msg.text}</p>
        )}
      </Card>
    </div>
  );
}
