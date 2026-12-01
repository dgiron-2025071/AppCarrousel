// Verificación de un proyecto Supabase ya desplegado.
//
// Solo usa la URL del proyecto y una clave pública (anon o publishable).
// Nunca acepta ni imprime `service_role`: si detecta una clave secreta,
// se detiene antes de hacer peticiones.

import { FUNCIONES, RPCS, TABLAS, VISTAS } from "./contrato.mjs";

const RUTA_SALUD = "/auth/v1/health";
const RUTA_REST = "/rest/v1";

function mensajeDeError(error) {
  if (error?.name === "AbortError") return "tiempo de espera agotado";
  return error?.message ?? String(error);
}

export function normalizarUrl(valor) {
  const texto = String(valor ?? "").trim();
  if (!texto) throw new Error("Falta la URL del proyecto Supabase.");
  let url;
  try {
    url = new URL(texto);
  } catch {
    throw new Error("La URL del proyecto no es válida.");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("La URL debe empezar por https:// (o http:// en local).");
  }
  const esLocal = ["localhost", "127.0.0.1", "::1"].includes(url.hostname);
  if (url.protocol === "http:" && !esLocal) {
    throw new Error("Usa https:// para un proyecto real.");
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error("Pega solo la URL base del proyecto, sin credenciales ni parámetros.");
  }
  if (url.pathname !== "/" && url.pathname !== "") {
    throw new Error("Pega solo la URL base, por ejemplo https://tu-proyecto.supabase.co");
  }
  return url.origin;
}

function rolDeJwt(clave) {
  const partes = clave.split(".");
  if (partes.length !== 3) return null;
  try {
    const payload = JSON.parse(
      Buffer.from(partes[1], "base64url").toString("utf8"),
    );
    return typeof payload?.role === "string" ? payload.role : null;
  } catch {
    return null;
  }
}

export function validarClavePublica(valor) {
  const clave = String(valor ?? "").trim();
  if (!clave) {
    throw new Error("Falta la clave pública (anon key o publishable key).");
  }
  if (clave.startsWith("sb_secret_")) {
    throw new Error("Esa es una clave secreta. Usa solo la anon/publishable key.");
  }
  if (rolDeJwt(clave) === "service_role") {
    throw new Error(
      "Esa clave es service_role. Esta verificación solo acepta la anon/publishable key.",
    );
  }
  return clave;
}

function cabeceras(clave, extra = {}) {
  return {
    apikey: clave,
    Authorization: `Bearer ${clave}`,
    Accept: "application/json",
    ...extra,
  };
}

function detalleError(cuerpo) {
  if (cuerpo && typeof cuerpo === "object") {
    return [cuerpo.code, cuerpo.message].filter(Boolean).join(": ") ||
      "sin detalle";
  }
  if (typeof cuerpo === "string") return cuerpo.slice(0, 200);
  return "sin detalle";
}

async function pedir(fetchImpl, url, opciones, timeoutMs) {
  const controlador = new AbortController();
  const temporizador = setTimeout(() => controlador.abort(), timeoutMs);
  try {
    const respuesta = await fetchImpl(url, {
      ...opciones,
      signal: controlador.signal,
    });
    const texto = await respuesta.text();
    let cuerpo = null;
    if (texto) {
      try {
        cuerpo = JSON.parse(texto);
      } catch {
        cuerpo = texto.slice(0, 200);
      }
    }
    return { estado: respuesta.status, cuerpo };
  } finally {
    clearTimeout(temporizador);
  }
}

async function comprobar(id, etiqueta, funcion, agregar) {
  try {
    const resultado = await funcion();
    agregar(id, etiqueta, resultado.ok, resultado.detalle);
  } catch (error) {
    agregar(id, etiqueta, false, `Error de red: ${mensajeDeError(error)}`);
  }
}

async function revisarRelacion(base, tabla, clave, fetchImpl, timeoutMs) {
  const r = await pedir(
    fetchImpl,
    `${base}${RUTA_REST}/${tabla}?select=*&limit=1`,
    { headers: cabeceras(clave) },
    timeoutMs,
  );

  if (r.estado === 200) {
    if (!Array.isArray(r.cuerpo)) {
      return { ok: false, detalle: "HTTP 200 sin una lista JSON." };
    }
    if (r.cuerpo.length > 0) {
      return {
        ok: false,
        detalle: `RLS no filtra: anon recibió ${r.cuerpo.length} fila(s).`,
      };
    }
    return { ok: true, detalle: "existe y anon no ve filas." };
  }
  if (r.estado === 401 || r.estado === 403) {
    return {
      ok: true,
      detalle: `existe y anon está bloqueado (HTTP ${r.estado}).`,
    };
  }
  if (r.estado === 404) {
    return {
      ok: false,
      detalle:
        `no existe o no está expuesta (${detalleError(r.cuerpo)}). ` +
        "Aplica las migraciones y recarga el esquema.",
    };
  }
  return {
    ok: false,
    detalle: `HTTP ${r.estado}: ${detalleError(r.cuerpo)}`,
  };
}

async function revisarRpc(base, rpc, clave, fetchImpl, timeoutMs) {
  const r = await pedir(
    fetchImpl,
    `${base}${RUTA_REST}/rpc/${rpc.nombre}`,
    {
      method: "POST",
      headers: cabeceras(clave, { "Content-Type": "application/json" }),
      body: JSON.stringify(rpc.cuerpo),
    },
    timeoutMs,
  );

  if (r.estado >= 200 && r.estado < 300) {
    return {
      ok: false,
      detalle:
        `anon pudo ejecutarla (HTTP ${r.estado}). Revisa los GRANT de la función.`,
    };
  }
  if (r.estado === 401 || r.estado === 403) {
    return {
      ok: true,
      detalle: `existe y anon no puede ejecutarla (HTTP ${r.estado}).`,
    };
  }
  const detalle = detalleError(r.cuerpo);
  if (r.cuerpo?.code === "42501" || /permission denied/i.test(detalle)) {
    return { ok: true, detalle: `existe y anon no puede ejecutarla (${detalle}).` };
  }
  if (r.estado === 404) {
    return {
      ok: false,
      detalle:
        `no existe o cambió su firma (${detalle}). ` +
        "Compara los parámetros con la migración vigente.",
    };
  }
  return { ok: false, detalle: `HTTP ${r.estado}: ${detalle}` };
}

async function revisarFuncion(base, nombre, clave, fetchImpl, timeoutMs) {
  const url = `${base}/functions/v1/${nombre}`;

  const opciones = await pedir(
    fetchImpl,
    url,
    {
      method: "OPTIONS",
      headers: cabeceras(clave, { "Access-Control-Request-Method": "POST" }),
    },
    timeoutMs,
  );

  const sinSesion = await pedir(
    fetchImpl,
    url,
    {
      method: "POST",
      headers: cabeceras(clave, { "Content-Type": "application/json" }),
      body: "{}",
    },
    timeoutMs,
  );

  const publicada = opciones.estado !== 404 || sinSesion.estado !== 404;
  if (!publicada) {
    return {
      ok: false,
      detalle: "no está desplegada (HTTP 404). Despliega la Edge Function.",
    };
  }
  if (sinSesion.estado === 401 || sinSesion.estado === 403) {
    return {
      ok: true,
      detalle: `desplegada y exige sesión (HTTP ${sinSesion.estado}).`,
    };
  }
  if (sinSesion.estado === 500) {
    return {
      ok: false,
      detalle:
        `desplegada pero devolvió 500 (${detalleError(sinSesion.cuerpo)}). ` +
        "Revisa los secretos de la función.",
    };
  }
  return {
    ok: false,
    detalle:
      `respuesta inesperada sin sesión: HTTP ${sinSesion.estado} ` +
      `(${detalleError(sinSesion.cuerpo)}).`,
  };
}

export async function ejecutarVerificacion(opciones) {
  const base = normalizarUrl(opciones.url);
  const clave = validarClavePublica(opciones.anonKey);
  const fetchImpl = opciones.fetchImpl ?? fetch;
  const timeoutMs = Number.isSafeInteger(opciones.timeoutMs)
    ? opciones.timeoutMs
    : 10000;

  const resultados = [];
  const agregar = (id, etiqueta, ok, detalle) =>
    resultados.push({ id, etiqueta, ok, detalle });

  await comprobar(
    "auth",
    "Auth responde",
    async () => {
      const r = await pedir(
        fetchImpl,
        `${base}${RUTA_SALUD}`,
        { headers: { apikey: clave } },
        timeoutMs,
      );
      return r.estado === 200
        ? { ok: true, detalle: `HTTP ${r.estado}.` }
        : { ok: false, detalle: `HTTP ${r.estado}: ${detalleError(r.cuerpo)}` };
    },
    agregar,
  );

  for (const tabla of TABLAS) {
    await comprobar(
      `tabla:${tabla}`,
      `Tabla ${tabla}`,
      () => revisarRelacion(base, tabla, clave, fetchImpl, timeoutMs),
      agregar,
    );
  }

  for (const vista of VISTAS) {
    await comprobar(
      `vista:${vista}`,
      `Vista ${vista}`,
      () => revisarRelacion(base, vista, clave, fetchImpl, timeoutMs),
      agregar,
    );
  }

  for (const rpc of RPCS) {
    await comprobar(
      `rpc:${rpc.nombre}`,
      `RPC ${rpc.nombre}`,
      () => revisarRpc(base, rpc, clave, fetchImpl, timeoutMs),
      agregar,
    );
  }

  for (const funcion of FUNCIONES) {
    await comprobar(
      `funcion:${funcion}`,
      `Edge Function ${funcion}`,
      () => revisarFuncion(base, funcion, clave, fetchImpl, timeoutMs),
      agregar,
    );
  }

  const correctos = resultados.filter((r) => r.ok).length;
  return {
    ok: correctos === resultados.length,
    total: resultados.length,
    correctos,
    fallos: resultados.length - correctos,
    resultados,
  };
}

export function formatearResultados(resultados) {
  return resultados
    .map((r) => `${r.ok ? "OK   " : "FALLA"} ${r.etiqueta} — ${r.detalle}`)
    .join("\n");
}
