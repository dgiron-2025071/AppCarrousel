// Capa HTTP: construccion de respuestas y traduccion de fallos no controlados.

import { esTimeout } from "./errores.ts";

export const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// Cabeceras independientes de CORS. No cambian permisos: evitan que el
// navegador adivine otro tipo de contenido, guarden en cache una respuesta con
// datos de Auth o envien el `Referer` a terceros.
export const SEGURIDAD = {
  "X-Content-Type-Options": "nosniff",
  "Cache-Control": "no-store",
  "Referrer-Policy": "no-referrer",
};

export function cabeceras(extra: Record<string, string> = {}) {
  return { ...CORS, ...SEGURIDAD, ...extra };
}

export function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: cabeceras({ "Content-Type": "application/json" }),
  });
}

export function error(mensaje: string, status = 400): Response {
  return json({ error: mensaje }, status);
}

// `Response` es inmutable: se clona con las mismas cabeceras mas el
// identificador de la peticion. Asi el mensaje que ve la persona se puede
// cruzar con el log del servidor sin exponer detalles internos.
export function sellar(respuesta: Response, idPeticion: string): Response {
  const resultado = new Headers(respuesta.headers);
  for (const [nombre, valor] of Object.entries(SEGURIDAD)) {
    resultado.set(nombre, valor);
  }
  resultado.set("X-Request-Id", idPeticion);
  return new Response(respuesta.body, {
    status: respuesta.status,
    headers: resultado,
  });
}

export function respuestaFalloNoControlado(
  fallo: unknown,
  idPeticion?: string,
): Response {
  if (esTimeout(fallo)) {
    return error(
      "Una dependencia no respondió a tiempo. Intenta de nuevo.",
      504,
    );
  }
  console.error(
    `Error no controlado en invitar-usuario${
      idPeticion ? ` (${idPeticion})` : ""
    }`,
    fallo,
  );
  return error("Error interno de la función.", 500);
}
