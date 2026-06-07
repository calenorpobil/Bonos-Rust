// Migración de despliegue de Anchor. Se ejecuta con `anchor migrate`.
// Por defecto no hace nada extra: el despliegue lo realiza `anchor deploy`.
import * as anchor from "@coral-xyz/anchor";

module.exports = async function (provider: anchor.AnchorProvider) {
  anchor.setProvider(provider);
  // Aquí podrían inicializarse cuentas globales si el programa las necesitara.
};
