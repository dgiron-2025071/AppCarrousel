// Extrae las tablas y columnas que consumen los clientes del backend para
// contrastarlas con el catálogo real de PostgreSQL.
//
// No es un parser de Dart: reconoce exactamente las formas que usa este
// repositorio (`.from('tabla')` seguido de `.select`, `.insert`, `.update`,
// `.eq` u `.order`) y el catálogo del front de pruebas. Si algún día se cambia
// el estilo de las consultas, la prueba de "tablas reconocidas" avisa.
//
// La lista es deliberadamente tolerante: cualquier fragmento que no sea un
// identificador simple (`*`, relaciones anidadas, alias, casts) se ignora. El
// objetivo es detectar columnas que la app espera y la base ya no tiene, no
// validar la sintaxis de PostgREST.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const IDENTIFICADOR = /^[a-z_][a-z0-9_]*$/;
const MAX_CADENA = 2000;

function agregar(mapa, tabla, columnas) {
  if (!IDENTIFICADOR.test(tabla)) return;
  if (!mapa.has(tabla)) mapa.set(tabla, new Set());
  for (const columna of columnas) {
    if (IDENTIFICADOR.test(columna)) mapa.get(tabla).add(columna);
  }
}

// Lista de columnas de un `select` de PostgREST: `id, nombre, activo`.
export function columnasDeLista(texto) {
  return [...new Set(
    String(texto)
      .split(",")
      .map((parte) => parte.trim())
      .filter((parte) => IDENTIFICADOR.test(parte)),
  )];
}

// Claves de un mapa Dart/JS con comillas: `'columna': valor`.
export function clavesDeMapa(texto) {
  const claves = [];
  const patron = /(['"])([a-z_][a-z0-9_]*)\1\s*:/g;
  let coincidencia;
  while ((coincidencia = patron.exec(texto)) !== null) {
    claves.push(coincidencia[2]);
  }
  return claves;
}

// Recorre un archivo Dart y devuelve un Map<tabla, Set<columna>>.
export function extraerDeDart(codigo) {
  const mapa = new Map();
  const desde = /\.from\(\s*(['"])([a-z_][a-z0-9_]*)\1\s*\)/g;
  let coincidencia;

  while ((coincidencia = desde.exec(codigo)) !== null) {
    const tabla = coincidencia[2];
    const inicio = coincidencia.index + coincidencia[0].length;
    const puntoYComa = codigo.indexOf(";", inicio);
    const fin = puntoYComa === -1
      ? Math.min(codigo.length, inicio + MAX_CADENA)
      : Math.min(puntoYComa, inicio + MAX_CADENA);
    const cadena = codigo.slice(inicio, fin);
    const columnas = [];

    for (const seleccion of cadena.matchAll(/\.select\(\s*([\s\S]*?)\)/g)) {
      for (const literal of seleccion[1].matchAll(/'([^']*)'|"([^"]*)"/g)) {
        columnas.push(...columnasDeLista(literal[1] ?? literal[2] ?? ""));
      }
    }

    for (const mutacion of cadena.matchAll(/\.(?:insert|update|upsert)\(\s*\{([\s\S]*?)\}/g)) {
      columnas.push(...clavesDeMapa(mutacion[1]));
    }

    for (const filtro of cadena.matchAll(
      /\.(?:eq|neq|gt|gte|lt|lte|like|ilike|is|in|contains|containedBy|overlaps|filter|order)\(\s*['"]([a-z_][a-z0-9_]*)['"]/g,
    )) {
      columnas.push(filtro[1]);
    }

    agregar(mapa, tabla, columnas);
  }

  return mapa;
}

// Recorre el catálogo exportado por `tools/front-pruebas/presets.mjs`.
// Las acciones RPC quedan fuera: sus claves son parámetros de función, no
// columnas, y su contrato ya lo cubre `tools/verificar-backend`.
export function extraerDePresets(modulo) {
  const mapa = new Map();
  const entradas = [];

  for (const consulta of modulo.CONSULTAS ?? []) {
    entradas.push({ ruta: consulta.ruta, cuerpo: null });
  }
  for (const accion of modulo.ACCIONES ?? []) {
    if (accion.tipo !== "rest") continue;
    entradas.push({ ruta: accion.ruta, cuerpo: accion.cuerpo ?? null });
  }

  for (const { ruta, cuerpo } of entradas) {
    const url = new URL(String(ruta), "https://local.invalid");
    const partes = url.pathname.split("/").filter(Boolean);
    if (partes[0] !== "rest" || partes[1] !== "v1" || partes.length !== 3) {
      continue;
    }
    const tabla = partes[2];
    const columnas = [];

    for (const [clave, valor] of url.searchParams) {
      if (clave === "select") {
        columnas.push(...columnasDeLista(valor));
      } else if (clave === "order") {
        columnas.push(...valor.split(",").map((parte) => parte.split(".")[0]));
      } else if (valor.startsWith("eq.")) {
        columnas.push(clave);
      }
    }

    if (cuerpo && typeof cuerpo === "object" && !Array.isArray(cuerpo)) {
      columnas.push(...Object.keys(cuerpo));
    }

    agregar(mapa, tabla, columnas);
  }

  return mapa;
}

function archivosDart(directorio, salida = []) {
  for (const entrada of readdirSync(directorio, { withFileTypes: true })) {
    const ruta = join(directorio, entrada.name);
    if (entrada.isDirectory()) {
      archivosDart(ruta, salida);
    } else if (entrada.name.endsWith(".dart")) {
      salida.push(ruta);
    }
  }
  return salida;
}

// Une la app móvil y el front de pruebas en un solo Map<tabla, Set<columna>>.
export async function extraerContratoClientes(raiz) {
  const mapa = new Map();

  for (const archivo of archivosDart(join(raiz, "apps", "mobile", "lib"))) {
    for (const [tabla, columnas] of extraerDeDart(readFileSync(archivo, "utf8"))) {
      agregar(mapa, tabla, columnas);
    }
  }

  const presets = await import(
    pathToFileURL(join(raiz, "tools", "front-pruebas", "presets.mjs")).href
  );
  for (const [tabla, columnas] of extraerDePresets(presets)) {
    agregar(mapa, tabla, columnas);
  }

  return mapa;
}

// Compara el contrato con el catálogo real. `reales` es Map<tabla, Set<columna>>
// armado desde `information_schema.columns`.
export function faltantes(contrato, reales) {
  const faltan = [];
  for (const [tabla, columnas] of contrato) {
    const disponibles = reales.get(tabla);
    if (!disponibles) {
      faltan.push(`${tabla} (tabla ausente)`);
      continue;
    }
    for (const columna of columnas) {
      if (!disponibles.has(columna)) faltan.push(`${tabla}.${columna}`);
    }
  }
  return faltan.sort();
}
