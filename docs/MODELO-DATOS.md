# Modelo de datos (MongoDB) — Fase 2

> **Estrategia:** el estado y las transacciones (balances, propiedad de bonos) viven en **Solana**
> (fuente de verdad). MongoDB guarda **metadatos e índices** para consultas rápidas e históricos.

## Colecciones

### `tokens`
Datos básicos de cada token creado. Para bonos, campos extra del caso de negocio.

| Campo | Tipo | Notas |
|-------|------|-------|
| `mint` | string | **clave única** (dirección del mint en Solana) |
| `kind` | `"stablecoin" \| "bono"` | tipo de token |
| `name`, `symbol`, `decimals`, `supply` | — | datos básicos |
| `creator` | string | wallet que lo creó |
| `createdAt` | ISO date | |
| `nominal`, `interes`, `duracionAnios` | number | **solo bonos** |
| `cuponAnual`, `totalCupones`, `fechaVencimiento`, `primaReembolso` | — | derivados (solo bonos) |

### `purchases` (compras)
Una fila por compra atómica realizada en el marketplace.

| Campo | Tipo |
|-------|------|
| `buyer`, `issuer` | string |
| `bondMint`, `paymentMint` | string |
| `quantity`, `pricePerBond`, `totalPaid` | number |
| `signature` | string (firma de la tx de Solana) |
| `createdAt` | ISO date |

### `holders` (bonistas)
Saldo agregado **indicativo** por (bono, propietario). Solana sigue siendo la verdad.

| Campo | Tipo | Notas |
|-------|------|-------|
| `bondMint`, `owner` | string | **índice único compuesto** |
| `quantity` | number | nº de bonos conocido |
| `avgPrice` | number | precio medio ponderado |
| `updatedAt` | ISO date | |

### `couponPayments` (pagos de cupones)
Un documento por evento de pago, con el **desglose por tenedor**.

| Campo | Tipo |
|-------|------|
| `bondMint`, `issuer`, `paymentMint` | string |
| `totalPaid` | number |
| `breakdown` | `[{ owner, bonds, amount }]` |
| `signatures` | string[] (una por lote) |
| `createdAt` | ISO date |

## Diagrama de relaciones

```
        tokens (mint) ─────────────────────────────────────────────┐
          ▲  kind=bono                                              │ kind=stablecoin
          │                                                         │
          │ bondMint                                                │ paymentMint
          │                                                         │
   ┌──────┴───────┐        buyer/owner        ┌──────────────┐      │
   │  purchases   │ ─────────────────────────▶│   holders    │      │
   │ (cada compra)│   (actualiza saldo agreg.) │ (bono,owner) │      │
   └──────┬───────┘                            └──────┬───────┘      │
          │ bondMint                                  │ owner        │
          │                                           │              │
          ▼                                           ▼              │
   ┌─────────────────────────────────────────────────────────┐      │
   │                    couponPayments                        │◀─────┘
   │  issuer paga → breakdown[{owner, bonds, amount}] por bono │
   └─────────────────────────────────────────────────────────┘
```

- **tokens 1—N purchases**: un bono (mint) tiene muchas compras.
- **purchases → holders**: cada compra actualiza el saldo agregado del tenedor (`quantity`, `avgPrice`).
- **holders 1—N couponPayments.breakdown**: cada pago reparte importes a los tenedores actuales.
- **stablecoin (tokens)**: referenciada por `paymentMint` en compras y pagos de cupones.

## Relación con Solana

| Dato | Fuente de verdad | Copia/índice en Mongo |
|------|------------------|------------------------|
| Balances de tokens | Solana (ATAs) | `holders.quantity` (indicativo) |
| Propiedad / escrow | Programa Anchor (`BondListing` + escrow PDA) | — |
| Histórico de compras | Firmas en el ledger | `purchases` |
| Histórico de cupones | Transferencias SPL | `couponPayments` |
