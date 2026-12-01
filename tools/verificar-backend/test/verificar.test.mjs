// Pruebas del verificador con un `fetch` falso. No usan red ni credenciales.
//
// Ejecución: node tools/verificar-backend/test/verificar.test.mjs

import assert from "node:assert/strict";

import { FUNCIONES, RPCS, TABLAS, VISTAS } from "../lib/contrato.mjs";
import {
  ejecutarVerificacion,
  formatearResultados,
  normalizarUrl,
  validarClavePublica,
} from "../lib/verificar.mjs";

function jwt(rol) {
  const codificar = (objeto) =>
    Buffer.from(JSON.stringify(objeto)).toString("base64url");
  return `${codificar({ alg: "none" })}.${codificar({ role: rol })}.firma`;
}

const CLAVE = jwt("anon");

function crearFetch(manejador) {
  const llamadas = [];
  const impl = async (url, opciones = {}) => {
    const registro = {
      url: String(url),
      metodo: opciones.method ?? "GET",
      cabeceras: opciones.headers ?? {},
      cuerpo: opciones.body,
    };
    llamadas.push(registro);
    const respuesta = await manejador(new URL(String(url)), opciones);
    if (!respuesta) throw new Error(`sin respuesta para ${url}`);
    return {
      status: respuesta.estado,
      text: async () =>
        typeof respuesta.cuerpo === "string"
          ? respuesta.cuerpo
          : JSON.stringify(respuesta.cuerpo ?? null),
    };
  };
  impl.llamadas = llamadas;
  return impl;
}

function manejadorFeliz(url, opciones = {}) {
  if (url.pathname === "/auth/v1/health") {
    return { estado: 200, cuerpo: { name: "GoTrue" } };
  }
  if (url.pathname.startsWith("/rest/v1/rpc/")) {
    return {
      estado: 401,
      cuerpo: { code: "42501", message: "permission denied for function" },
    };
  }
  if (url.pathname === "/functions/v1/invitar-usuario") {
    return opciones.method === "POST"
      ? { estado: 401, cuerpo: { error: "Falta la sesión." } }
      : { estado: 200, cuerpo: "ok" };
  }
  if (url.pathname.startsWith("/rest/v1/")) {
    if (url.pathname.endsWith("/perfiles")) {
      return { estado: 403, cuerpo: { message: "denied" } };
    }
    return { estado: 200, cuerpo: [] };
  }
  return { estado: 404, cuerpo: {} };
}

function buscar(resultado, id) {
  return resultado.resultados.find((r) => r.id === id);
}

// --- URL y clave -----------------------------------------------------------

assert.equal(
  normalizarUrl("https://abc.supabase.co/"),
  "https://abc.supabase.co",
);
assert.equal(normalizarUrl("http://localhost:54321"), "http://localhost:54321");
assert.throws(() => normalizarUrl("http://abc.supabase.co"), /https/);
assert.throws(() => normalizarUrl("https://abc.supabase.co/rest/v1"), /base/);
assert.throws(() => normalizarUrl("https://user:pass@abc.supabase.co"), /base|credenciales/);

assert.equal(validarClavePublica("sb_publishable_abc"), "sb_publishable_abc");
assert.equal(validarClavePublica(CLAVE), CLAVE);
assert.throws(() => validarClavePublica(""), /Falta/);
assert.throws(() => validarClavePublica("sb_secret_abc"), /secreta/);
assert.throws(() => validarClavePublica(jwt("service_role")), /service_role/);

// --- Camino feliz ----------------------------------------------------------

const fetchFeliz = crearFetch(manejadorFeliz);
const feliz = await ejecutarVerificacion({
  url: "https://abc.supabase.co/",
  anonKey: CLAVE,
  fetchImpl: fetchFeliz,
});

const esperados = 1 + TABLAS.length + VISTAS.length + RPCS.length +
  FUNCIONES.length;
assert.equal(feliz.total, esperados, "faltan comprobaciones");
assert.equal(feliz.fallos, 0, formatearResultados(feliz.resultados));
assert.equal(feliz.ok, true);
assert.equal(buscar(feliz, "tabla:perfiles").ok, true);
assert.equal(buscar(feliz, "rpc:ajustar_jornada").ok, true);
assert.equal(buscar(feliz, "funcion:invitar-usuario").ok, true);

const llamadaTabla = fetchFeliz.llamadas.find((l) =>
  l.url.includes("/rest/v1/empresas?")
);
assert.ok(llamadaTabla, "debe consultar la tabla empresas");
assert.equal(llamadaTabla.cabeceras.apikey, CLAVE);
assert.equal(llamadaTabla.cabeceras.Authorization, `Bearer ${CLAVE}`);

const llamadaRpc = fetchFeliz.llamadas.find((l) =>
  l.url.endsWith("/rpc/aprobar_registro")
);
assert.ok(llamadaRpc, "debe probar la RPC aprobar_registro");
assert.equal(JSON.parse(llamadaRpc.cuerpo).p_puesto_id, null);

const texto = formatearResultados(feliz.resultados);
assert.ok(!texto.includes(CLAVE), "la salida no debe incluir la clave");
assert.ok(!JSON.stringify(feliz).includes(CLAVE), "el JSON no debe incluir la clave");

// --- Tabla ausente ---------------------------------------------------------

const fetchSinTabla = crearFetch((url, opciones) => {
  if (url.pathname.endsWith("/empresas")) {
    return {
      estado: 404,
      cuerpo: { code: "PGRST205", message: "Could not find the table" },
    };
  }
  return manejadorFeliz(url, opciones);
});
const sinTabla = await ejecutarVerificacion({
  url: "https://abc.supabase.co",
  anonKey: CLAVE,
  fetchImpl: fetchSinTabla,
});
assert.equal(sinTabla.ok, false);
assert.equal(buscar(sinTabla, "tabla:empresas").ok, false);
assert.match(buscar(sinTabla, "tabla:empresas").detalle, /no existe|migraciones/);

// --- RLS que filtra mal ----------------------------------------------------

const fetchConFuga = crearFetch((url, opciones) => {
  if (url.pathname.endsWith("/jornadas")) {
    return { estado: 200, cuerpo: [{ id: "fila-filtrada" }] };
  }
  return manejadorFeliz(url, opciones);
});
const conFuga = await ejecutarVerificacion({
  url: "https://abc.supabase.co",
  anonKey: CLAVE,
  fetchImpl: fetchConFuga,
});
assert.equal(conFuga.ok, false);
assert.equal(buscar(conFuga, "tabla:jornadas").ok, false);
assert.match(buscar(conFuga, "tabla:jornadas").detalle, /RLS/);

// --- RPC ejecutable por anon ----------------------------------------------

const fetchRpcAbierta = crearFetch((url, opciones) => {
  if (url.pathname.endsWith("/rpc/ajustar_jornada")) {
    return { estado: 200, cuerpo: "00000000-0000-4000-8000-000000000000" };
  }
  return manejadorFeliz(url, opciones);
});
const rpcAbierta = await ejecutarVerificacion({
  url: "https://abc.supabase.co",
  anonKey: CLAVE,
  fetchImpl: fetchRpcAbierta,
});
assert.equal(rpcAbierta.ok, false);
assert.equal(buscar(rpcAbierta, "rpc:ajustar_jornada").ok, false);
assert.match(buscar(rpcAbierta, "rpc:ajustar_jornada").detalle, /anon pudo/);

// Un 400 con "permission denied" sigue siendo un rechazo correcto.
const fetchRpc400 = crearFetch((url, opciones) => {
  if (url.pathname.startsWith("/rest/v1/rpc/")) {
    return {
      estado: 400,
      cuerpo: { code: "42501", message: "permission denied for function" },
    };
  }
  return manejadorFeliz(url, opciones);
});
const rpc400 = await ejecutarVerificacion({
  url: "https://abc.supabase.co",
  anonKey: CLAVE,
  fetchImpl: fetchRpc400,
});
assert.equal(rpc400.ok, true);
assert.equal(buscar(rpc400, "rpc:ajustar_jornada").ok, true);

// Un 400 sin código de permisos es una respuesta rara: se reporta.
const raro = crearFetch((url, opciones) => {
  if (url.pathname.startsWith("/rest/v1/rpc/")) {
    return { estado: 400, cuerpo: { message: "bad request" } };
  }
  return manejadorFeliz(url, opciones);
});
const raroResultado = await ejecutarVerificacion({
  url: "https://abc.supabase.co",
  anonKey: CLAVE,
  fetchImpl: raro,
});
assert.equal(raroResultado.ok, false);
assert.equal(buscar(raroResultado, "rpc:ajustar_jornada").ok, false);

// --- Edge Function no desplegada ------------------------------------------

const fetchSinFuncion = crearFetch((url, opciones) => {
  if (url.pathname.startsWith("/functions/v1/")) {
    return { estado: 404, cuerpo: { message: "not found" } };
  }
  return manejadorFeliz(url, opciones);
});
const sinFuncion = await ejecutarVerificacion({
  url: "https://abc.supabase.co",
  anonKey: CLAVE,
  fetchImpl: fetchSinFuncion,
});
assert.equal(sinFuncion.ok, false);
assert.equal(buscar(sinFuncion, "funcion:invitar-usuario").ok, false);
assert.match(buscar(sinFuncion, "funcion:invitar-usuario").detalle, /404/);

// --- Error de red en una comprobación -------------------------------------

const fetchConFallo = crearFetch((url, opciones) => {
  if (url.pathname === "/auth/v1/health") throw new Error("sin conexión");
  return manejadorFeliz(url, opciones);
});
const conFallo = await ejecutarVerificacion({
  url: "https://abc.supabase.co",
  anonKey: CLAVE,
  fetchImpl: fetchConFallo,
});
assert.equal(conFallo.ok, false);
assert.equal(buscar(conFallo, "auth").ok, false);
assert.match(buscar(conFallo, "auth").detalle, /sin conexión/);

console.log(
  `verificador del backend: ${esperados} comprobaciones por corrida, ` +
    `7 escenarios, 0 fallos`,
);
