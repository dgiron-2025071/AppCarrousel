// Verifica que un proyecto Supabase tenga las tablas, vistas, RPCs y la Edge
// Function del backend de Carrousel, y que `anon` siga bloqueado.
//
// Uso:
//   node tools/verificar-backend/index.mjs
//   node tools/verificar-backend/index.mjs --url https://... --anon-key ...
//
// Variables de entorno: SUPABASE_URL y SUPABASE_ANON_KEY.
// Nunca se guardan en disco ni se imprimen.

import { ejecutarVerificacion, formatearResultados } from "./lib/verificar.mjs";

const AYUDA = `Verificación del backend de Carrousel

Uso:
  node tools/verificar-backend/index.mjs
  node tools/verificar-backend/index.mjs --url <url> --anon-key <clave>
  node tools/verificar-backend/index.mjs --json

Opciones:
  --url <url>        URL base del proyecto (o SUPABASE_URL).
  --anon-key <clave> Clave pública anon/publishable (o SUPABASE_ANON_KEY).
  --timeout <ms>     Espera máxima por petición (por defecto 10000).
  --json             Salida legible por máquina.
  --help             Muestra esta ayuda.

Nunca uses la clave service_role ni la guardes en el repositorio.`;

function valorDeArgumento(nombre) {
  const indice = process.argv.indexOf(nombre);
  return indice >= 0 ? process.argv[indice + 1] : undefined;
}

if (process.argv.includes("--help") || process.argv.includes("-h")) {
  console.log(AYUDA);
  process.exit(0);
}

const url = valorDeArgumento("--url") ?? process.env.SUPABASE_URL;
const anonKey = valorDeArgumento("--anon-key") ??
  process.env.SUPABASE_ANON_KEY;
const timeoutTexto = valorDeArgumento("--timeout");
const timeoutMs = timeoutTexto === undefined ? undefined : Number(timeoutTexto);
const comoJson = process.argv.includes("--json");

if (!url || !anonKey) {
  console.error(
    "Faltan datos. Define SUPABASE_URL y SUPABASE_ANON_KEY, o usa --url y --anon-key.\n\n" +
      AYUDA,
  );
  process.exit(2);
}

try {
  const resultado = await ejecutarVerificacion({ url, anonKey, timeoutMs });

  if (comoJson) {
    console.log(JSON.stringify(resultado, null, 2));
  } else {
    console.log(`Verificando ${url.trim()}`);
    console.log(formatearResultados(resultado.resultados));
    console.log(
      `\nResultado: ${resultado.correctos} OK, ${resultado.fallos} falla(s).`,
    );
  }

  process.exit(resultado.ok ? 0 : 1);
} catch (error) {
  console.error(`No se pudo verificar: ${error?.message ?? error}`);
  process.exit(2);
}
