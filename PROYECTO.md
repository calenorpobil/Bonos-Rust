# Proyecto: Plataforma de Bonos de Deuda sobre Solana

> Documento maestro del proyecto. Consolida la descripción general, los datos de negocio y los
> requisitos de implementación recogidos en `README (3).md`, `README (4).md` y `Readme (5).md`.
> A partir de este documento se generarán ficheros de pasos (`PASO-XX-*.md`) para desarrollar
> el proyecto completo.

---

## 1. Visión general

Construir una aplicación descentralizada (dApp) sobre Solana que permita **emitir, comprar y
gestionar bonos de deuda tokenizados**, comprados con una o varias **stablecoins** propias.

La **fuente de verdad** del estado (balances, propiedad de bonos) es **Solana**; **MongoDB** se usa
como capa de metadatos e indexación para consultas rápidas e históricos.

El objetivo central es **comprender** el programa Anchor (PDAs, escrow, intercambio atómico) y todo
el flujo end-to-end, no solo ejecutarlo.

---

## 2. Estrategia de desarrollo por fases

El proyecto se desarrolla en dos fases. **La Fase 1 se implementa primero** y sirve como prueba de
concepto del modelo de tokens y operaciones antes de construir la dApp completa.

### Fase 1 — Script de prueba (SPL Token + TypeScript) ⟵ IMPLEMENTAR PRIMERO
Origen: `README (3).md`.

Sistema de scripts en TypeScript que valida el ciclo de vida básico de los bonos sobre un validador
local de Solana, usando directamente la librería SPL Token (sin programa Anchor todavía).

**Alcance:**
- Crear wallets: `emisorEuroCC`, `emisorBonoDeuda`, `adquirente1`, `adquirente2`.
- Airdrop de SOL a las cuentas necesarias.
- Crear el token **EuroCC** (stablecoin) y distribuirlo a emisor y adquirentes.
- Crear el token **BonoDeuda**.
- Comprar BonoDeuda pagando con EuroCC.
- Transferir BonoDeuda entre cuentas.
- Pagar cupones (intereses) en EuroCC a los tenedores.

**Entregable:** scripts ejecutables vía `npm run …` y un `token-info.json` generado.

### Fase 2 — Aplicación web (dApp completa con MCP server)
Origen: `Readme (5).md` y `README (4).md`.

Aplicación Next.js completa con programa Anchor on-chain, escrow vía PDA, marketplace de bonos,
faucet, pago de cupones, persistencia en MongoDB y un **MCP server** que expone las operaciones
(crear bonos, comprar, transferir, consultar saldos).

---

## 3. Conceptos de negocio a modelar

- **Nominal del bono:** valor de referencia de cada bono (p. ej. 1000 €).
- **Supply / emisión:** cantidad total emitida (p. ej. 1.000.000 ⇒ 1000 bonos de nominal 1000).
- **Interés (%):** porcentaje anual sobre el nominal (tipo fijo).
- **Cupón anual:** nominal × interés × nº de bonos del tenedor.
- **Duración:** vida del bono en años (típicamente 3, 4, 5, 7 o 10).
- **Devolución del nominal:** en el último año se paga el último cupón **y** se devuelve el nominal.
- **Prima de reembolso:** porcentaje extra pagado al vencimiento.
- **Emisor (issuer):** cuenta que crea el bono, lo lista y paga los cupones.
- **Tenedor (holder / bonista):** cuenta que compra bonos y recibe cupones.

### Datos del bono de referencia (caso de ejemplo)

| Concepto | Valor |
|----------|-------|
| Nominal (valor facial) | 1000 € |
| Fecha de emisión | 21 de abril de 2025 |
| Fecha de vencimiento | ~21 de abril de 2029 |
| Plazo | ~4 años |
| Cupón anual | 4 % del nominal = 40 € |
| Prima de reembolso al vencimiento | 7 % del nominal = 70 € |
| Pago de intereses | Anual, tipo fijo |

**Calendario de flujo de caja del inversor:**

| Fecha | Flujo | Concepto |
|-------|-------|----------|
| 21 abr 2026 | +40 € | Primer cupón |
| 21 abr 2027 | +40 € | Segundo cupón |
| 21 abr 2028 | +40 € | Tercer cupón |
| 21 abr 2029 | +1110 € | Último cupón (40) + nominal (1000) + prima (70) |

---

## 4. Tokens del sistema (Fase 1)

**EuroCC (EUROCC)** — Stablecoin
- Decimales: 2
- Supply inicial: 1.000.000.000,00 EUROCC

**BonoDeuda (BONO)** — Token de bono
- Decimales: 0 (un token = un bono)
- Supply inicial: 10.000 BONO

---

## 5. Requisitos funcionales (Fase 2 — dApp)

1. **Conexión de wallet** — conectar/desconectar con Phantom, mostrar balance de SOL, cambiar de
   cuenta y reflejar el rol (comprador/emisor).
2. **Faucet** — entregar SOL (cantidad fija configurable) y stablecoins (hasta un límite por
   petición) desde una cuenta especial autorizada en el servidor (clave privada en variable de
   entorno).
3. **Creación de tokens** — crear stablecoins y bonos vía SPL. Al crear un bono se calcula y muestra
   cupón anual, total de cupones y fecha de vencimiento. Cada token se registra en Solana (mint) y
   en MongoDB.
4. **Listado de bonos (marketplace)** — el propietario lista bonos en escrow; listado incremental
   por lotes; fijar/actualizar precio; cancelar listado. Solo el propietario puede hacerlo.
5. **Compra atómica** — una única transacción que transfiere stablecoins comprador→emisor y bonos
   escrow→comprador; si algo falla, se revierte todo. Validar listado activo, stock y balance.
6. **Pago de cupones** — el emisor paga el cupón a todos los tenedores; importe por tenedor =
   nominal × interés × nº de bonos; validar balance previo; registrar el evento en MongoDB.
7. **Historial y consultas** — compras, cupones recibidos/pagados, balances por stablecoin y
   direcciones de mints/contratos.

---

## 6. Stack tecnológico

| Capa | Tecnología |
|------|------------|
| Blockchain | Solana (CLI + Test Validator) |
| Programa on-chain | Anchor (Rust) |
| Tokens | SPL Token |
| Frontend / Backend | Next.js (React 19), TypeScript, Tailwind CSS / Shadcn UI |
| Base de datos | MongoDB (Docker recomendado) |
| Wallet | Phantom + Solana Wallet Adapter |
| Cliente Solana | @solana/web3.js |
| Integración | MCP server (crear/comprar/transferir/consultar bonos) |

---

## 7. Requisitos del programa Anchor (Fase 2)

**Instrucciones mínimas:**
- `initialize_bond_listing` — crea el listado: genera PDA de escrow, registra emisor, cantidad,
  precio y stablecoin de pago, y transfiere los bonos del emisor al escrow.
- `purchase_bond` — compra atómica.
- `cancel_listing` — cancela un listado.
- `update_price` — actualiza el precio.

**PDA / escrow:** el intercambio se hace a través de una cuenta escrow representada por una PDA. Una
PDA no tiene clave privada: solo el programa puede firmar en su nombre, garantizando que los bonos
se muevan únicamente según las reglas del programa.

**Validaciones de compra:** listado activo, stock suficiente, cálculo correcto del precio total,
ejecución atómica de las dos transferencias y reversión ante fallo.

**Elementos adicionales:** estructura de datos del listado, eventos emitidos y códigos de error.

---

## 8. Modelo de datos (MongoDB — Fase 2)

Estrategia: transacciones y estado (balances, propiedad) → Solana; metadatos e índices → MongoDB.

Colecciones mínimas:
- **tokens** — datos básicos de cada token; si es bono, campos adicionales (nominal, interés,
  duración, etc.).
- **holders / bonistas** — qué bono, quién lo compró, cantidad y precio.
- **purchases (compras)** — comprador, bono, stablecoin, nº de bonos, precio/bono, total pagado y
  firma de la transacción.
- **coupon payments (pagos de cupones)** — por evento: bono, emisor, stablecoin, total pagado,
  desglose por tenedor, firma y fecha.

Documentar el diagrama de relaciones entre `bonistas`, `compras` y `pagos`.

---

## 9. Arquitectura general (Fase 2)

Tres capas:
1. **Presentación:** páginas Next.js + librerías de Solana en el cliente.
2. **Backend:** rutas API de Next.js (faucet, operaciones de servidor, acceso a MongoDB).
3. **Datos:** Solana (programa Anchor + cuentas SPL) como fuente de verdad + MongoDB para metadatos.

El usuario interactúa desde el navegador vía Phantom contra el programa Anchor, los tokens SPL y, en
paralelo, MongoDB.

---

## 10. Requisitos de seguridad

- Control de autoría: solo el emisor lista, actualiza precio, cancela y paga cupones de sus bonos.
- PDA/escrow para que los fondos se muevan solo según las reglas del programa.
- Atomicidad de la compra (todo o nada).
- Validaciones de balance y disponibilidad antes de ejecutar transacciones.
- Buenas prácticas en el programa Anchor y en la base de datos.

---

## 11. Entorno y despliegue

**Prerrequisitos:** Node.js ≥ 18, Solana CLI, Anchor, MongoDB (Docker recomendado).

**Pasos generales:**
1. Crear e inicializar el proyecto.
2. Instalar dependencias (Anchor, MongoDB, web3.js, SPL token, wallet adapter…).
3. Crear el programa Anchor (`anchor init`) e implementar `lib.rs`.
4. Configurar Solana hacia la blockchain local.
5. Levantar el validador local (`solana-test-validator`, persistente).
6. Crear wallets con el cliente de Solana.
7. Compilar y desplegar (`anchor build`, `anchor deploy`) → genera el IDL.
8. Llevar el IDL a la aplicación web.
9. Iniciar MongoDB (local o Docker).
10. Configurar variables de entorno (`MONGO_URI`, clave privada del faucet).
11. Iniciar el frontend.
12. Configurar Phantom en red **localhost**.

---

## 12. Extensiones sugeridas (objetivos formativos)

- Añadir validaciones de direcciones donde falten.
- Mejorar el faucet: limitar la cantidad por usuario.
- Añadir estadísticas.
- Implementar pruebas (tests).
- Optimización de transacciones: crear varias cuentas en una sola transacción, agrupar
  instrucciones.
- Manejo robusto de errores.

---

## 13. Próximos pasos

A partir de este documento se crearán ficheros de pasos para desarrollar el proyecto, empezando por
la **Fase 1**:

- `PASO-01-*.md` … — desglose de la Fase 1 (scripts SPL Token).
- (posteriormente) pasos de la Fase 2 (programa Anchor, dApp Next.js, MongoDB, MCP server).
