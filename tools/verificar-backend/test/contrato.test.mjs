// Prueba de contrato: el catálogo del verificador debe existir en las
// migraciones y en las Edge Functions del repositorio.
//
// Ejecución: node tools/verificar-backend/test/contrato.test.mjs

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  FUNCIONES,
  RPCS,
  TABLAS,
  VISTAS,
} from "../lib/contrato.mjs";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const migraciones = join(raiz, "supabase", "migrations");
const funciones = join(raiz, "supabase", "functions");

const sql = readdirSync(migraciones)
  .filter((archivo) => archivo.endsWith(".sql"))
  .sort()
  .map((archivo) => readFileSync(join(migraciones, archivo), "utf8"))
  .join("\n")
  .toLowerCase();

function assertUnicos(lista, nombre) {
  const unicos = new Set(lista);
  assert.equal(unicos.size, lista.length, `${nombre} tiene elementos repetidos`);
}

assertUnicos(TABLAS, "TABLAS");
assertUnicos(VISTAS, "VISTAS");
assertUnicos(RPCS.map((rpc) => rpc.nombre), "RPCS");
assertUnicos(FUNCIONES, "FUNCIONES");

for (const tabla of TABLAS) {
  assert.match(
    sql,
    new RegExp(`create table public\\.${tabla}\\s*\\(`),
    `la tabla ${tabla} no está declarada en supabase/migrations`,
  );
}

for (const vista of VISTAS) {
  assert.match(
    sql,
    new RegExp(`create (or replace )?view public\\.${vista}\\b`),
    `la vista ${vista} no está declarada en supabase/migrations`,
  );
}

for (const rpc of RPCS) {
  assert.match(
    sql,
    new RegExp(`create or replace function public\\.${rpc.nombre}\\s*\\(`),
    `la RPC ${rpc.nombre} no está declarada en supabase/migrations`,
  );
  assert.equal(
    typeof rpc.cuerpo,
    "object",
    `la RPC ${rpc.nombre} debe tener un cuerpo de prueba`,
  );
  assert.ok(!Array.isArray(rpc.cuerpo), `el cuerpo de ${rpc.nombre} debe ser objeto`);
}

for (const funcion of FUNCIONES) {
  assert.ok(
    existsSync(join(funciones, funcion, "index.ts")),
    `falta supabase/functions/${funcion}/index.ts`,
  );
}

const accionesDelFront = readFileSync(
  join(raiz, "tools", "front-pruebas", "presets.mjs"),
  "utf8",
);
for (const rpc of RPCS) {
  assert.ok(
    accionesDelFront.includes(`/rest/v1/rpc/${rpc.nombre}`),
    `el front de pruebas no cubre la RPC ${rpc.nombre}`,
  );
}

console.log(
  `contrato del backend: ${TABLAS.length} tablas, ${VISTAS.length} vistas, ` +
    `${RPCS.length} RPC, ${FUNCIONES.length} función, 0 fallos`,
);
