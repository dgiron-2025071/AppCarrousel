// Pruebas del extractor de columnas de los clientes.
// No necesitan PostgreSQL ni red.
//
// Ejecución: node --test tools/db-validation/clientes.test.mjs

import assert from "node:assert/strict";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  clavesDeMapa,
  columnasDeLista,
  extraerContratoClientes,
  extraerDeDart,
  extraerDePresets,
  faltantes,
} from "./clientes.mjs";

const raiz = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

test("columnasDeLista ignora comodines, relaciones anidadas y alias", () => {
  assert.deepEqual(
    columnasDeLista("id, nombre, *, centros_costo!fk(nombre), total:cantidad, x::text"),
    ["id", "nombre"],
  );
  assert.deepEqual(columnasDeLista(" activo , rol "), ["activo", "rol"]);
  assert.deepEqual(columnasDeLista(""), []);
});

test("clavesDeMapa lee las claves de un mapa Dart con comillas", () => {
  assert.deepEqual(
    clavesDeMapa(`'empresa_id': empresaId, 'dia_semana': dia, "activo": true`),
    ["empresa_id", "dia_semana", "activo"],
  );
});

test("extraerDeDart reconoce selects, inserts, filtros y órdenes", () => {
  const codigo = `
final filas = await _client
    .from('jornadas')
    .select(
      'id, empresa_id, entrada_en',
    )
    .eq('empleado_id', empleadoId)
    .order('entrada_en', ascending: false);

await _client.from('horarios').insert({
  'empresa_id': empresaId,
  'dia_semana': dia,
});

final perfil = await _client
    .from('perfiles')
    .select('*, centros_costo!perfiles_centro_fk(nombre)')
    .eq('id', userId)
    .maybeSingle();
`;

  const resultado = extraerDeDart(codigo);
  assert.deepEqual([...resultado.get("jornadas")].sort(), [
    "empleado_id",
    "empresa_id",
    "entrada_en",
    "id",
  ]);
  assert.deepEqual([...resultado.get("horarios")].sort(), ["dia_semana", "empresa_id"]);
  assert.deepEqual([...resultado.get("perfiles")], ["id"]);
});

test("extraerDeDart ignora tablas sin columnas reconocibles", () => {
  const resultado = extraerDeDart(
    "await _client.from('horarios').update(datos).eq('id', horarioId);",
  );
  assert.deepEqual([...resultado.get("horarios")], ["id"]);
});

test("extraerDePresets solo toma acciones REST y lee select, order y filtros", () => {
  const modulo = {
    CONSULTAS: [
      {
        ruta: "/rest/v1/jornadas?select=id,entrada_en&order=entrada_en.desc&limit=20",
      },
    ],
    ACCIONES: [
      {
        tipo: "rest",
        ruta: "/rest/v1/jornadas?id=eq.{{jornada}}",
        cuerpo: { salida_lat: "{{lat}}" },
      },
      {
        tipo: "rpc",
        ruta: "/rest/v1/rpc/ajustar_jornada",
        cuerpo: { p_jornada_id: "{{jornada}}" },
      },
      {
        tipo: "funcion",
        ruta: "/functions/v1/invitar-usuario",
        cuerpo: { email: "x@ejemplo.test" },
      },
    ],
  };

  const resultado = extraerDePresets(modulo);
  assert.deepEqual([...resultado.get("jornadas")].sort(), [
    "entrada_en",
    "id",
    "salida_lat",
  ]);
  assert.equal(resultado.has("ajustar_jornada"), false);
  assert.equal(resultado.has("email"), false);
});

test("extraerDePresets ignora rutas que no son tablas REST", () => {
  const resultado = extraerDePresets({
    CONSULTAS: [{ ruta: "/rest/v1/reporte_horas_extras?select=*&order=creado_en.desc" }],
    ACCIONES: [
      { tipo: "rest", ruta: "/rest/v1/parques_centros", cuerpo: { principal: false } },
    ],
  });
  assert.deepEqual([...resultado.get("reporte_horas_extras")], ["creado_en"]);
  assert.deepEqual([...resultado.get("parques_centros")], ["principal"]);
});

test("faltantes reporta columnas y tablas ausentes", () => {
  const reales = new Map([
    ["perfiles", new Set(["id", "activo"])],
  ]);
  const contrato = new Map([
    ["perfiles", new Set(["id", "activo", "inexistente"])],
    ["fantasma", new Set(["id"])],
  ]);
  assert.deepEqual(faltantes(contrato, reales), [
    "fantasma (tabla ausente)",
    "perfiles.inexistente",
  ]);
});

test("el contrato del repositorio cubre la app y el front", async () => {
  const contrato = await extraerContratoClientes(raiz);

  const tablasEsperadas = [
    "centros_costo",
    "cumplimiento_jornadas",
    "empresas",
    "horarios",
    "jornadas",
    "jornadas_ajustes",
    "parques",
    "parques_centros",
    "perfiles",
    "registros_pendientes",
    "reporte_horas_extras",
    "solicitudes_horas_extras",
  ];
  for (const tabla of tablasEsperadas) {
    assert.ok(contrato.has(tabla), `falta la tabla ${tabla} en el contrato`);
  }

  assert.ok(contrato.get("perfiles").has("nombre_completo"));
  assert.ok(contrato.get("jornadas").has("entrada_en"));
  assert.ok(contrato.get("jornadas").has("salida_lat"));
  assert.ok(contrato.get("solicitudes_horas_extras").has("comentario_admin"));
  assert.ok(contrato.get("empresas").has("zona_horaria"));
  assert.ok(contrato.get("horarios").has("dia_semana"));
  assert.ok(contrato.get("parques_centros").has("principal"));
  assert.ok(contrato.get("cumplimiento_jornadas").has("entrada_en"));
});
