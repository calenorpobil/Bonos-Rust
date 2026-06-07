# bonos-mcp — MCP server

Expone las operaciones de la dApp de bonos como **tools** MCP, reutilizando el IDL del programa
Anchor y la librería cliente (`src/solana.ts`). Firma en el servidor con una Keypair operadora.

## Tools

| Tool | Descripción | Parámetros |
|------|-------------|------------|
| `crear_bono` | Crea un mint de bono y acuña el supply | `nombre, supply, nominal, interes, duracion` |
| `comprar_bono` | Compra atómica vía el programa Anchor | `issuer, bondMint, paymentMint, quantity` |
| `transferir_bono` | Transfiere bonos a otra wallet | `bondMint, to, amount` |
| `consultar_bonos_y_saldo` | Tokens en posesión + saldo de SOL | `address` |

## Configuración

Variables de entorno (las inyecta el cliente MCP al lanzar el proceso):

```
NEXT_PUBLIC_RPC_URL=http://127.0.0.1:8899
MCP_SECRET_KEY=[ ... array JSON de bytes de la Keypair operadora ... ]
```

Genera la Keypair con `node ../scripts/gen-keypair.mjs` y fondéala (SOL + stablecoins).

## Build y ejecución

```bash
npm install
npm run build      # compila a dist/
npm start          # node dist/index.js  (transporte stdio)
# o en desarrollo:
npm run dev        # tsx src/index.ts
```

## Registro en un cliente MCP (p. ej. Claude Desktop / Claude Code)

`claude_desktop_config.json` (o `.mcp.json`):

```json
{
  "mcpServers": {
    "bonos": {
      "command": "node",
      "args": ["/ruta/absoluta/Bonos/mcp/dist/index.js"],
      "env": {
        "NEXT_PUBLIC_RPC_URL": "http://127.0.0.1:8899",
        "MCP_SECRET_KEY": "[12,34, ...]"
      }
    }
  }
}
```

Con Claude Code: `claude mcp add bonos -- node /ruta/Bonos/mcp/dist/index.js` (añade `--env` para las
variables) o edita el bloque `mcpServers` directamente.
