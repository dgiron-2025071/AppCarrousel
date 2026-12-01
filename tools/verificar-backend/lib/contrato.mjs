// Contrato mínimo del backend que consumen la app móvil y el front de pruebas.
// La prueba de contrato compara esta lista con las migraciones: si alguien
// renombra una tabla, una vista o una RPC sin actualizar a sus consumidores,
// la validación falla antes de desplegar.

export const UUID_CERO = "00000000-0000-4000-8000-000000000000";

export const TABLAS = [
  "empresas",
  "centros_costo",
  "parques",
  "perfiles",
  "jornadas",
  "solicitudes_horas_extras",
  "puestos",
  "horarios",
  "registros_pendientes",
  "parques_centros",
  "incidencias_jornada",
  "jornadas_ajustes",
];

export const VISTAS = [
  "reporte_horas_extras",
  "cumplimiento_jornadas",
];

// Cuerpo con la forma real de cada RPC. Se envía con la clave pública: la
// respuesta correcta es 401/403 (la función existe y `anon` no puede
// ejecutarla). Un 2xx sería una fuga de permisos.
export const RPCS = [
  {
    nombre: "solicitar_registro",
    cuerpo: {
      p_codigo_empresa: "__verificacion__",
      p_nombre_completo: "__verificacion__",
    },
  },
  {
    nombre: "aprobar_registro",
    cuerpo: {
      p_registro_id: UUID_CERO,
      p_centro_costo_id: UUID_CERO,
      p_puesto_id: null,
    },
  },
  {
    nombre: "rechazar_registro",
    cuerpo: {
      p_registro_id: UUID_CERO,
      p_motivo: "__verificacion__",
    },
  },
  {
    nombre: "ajustar_jornada",
    cuerpo: {
      p_jornada_id: UUID_CERO,
      p_entrada_en: "2000-01-01T00:00:00Z",
      p_salida_en: "2000-01-01T01:00:00Z",
      p_motivo: "__verificacion__",
    },
  },
];

export const FUNCIONES = ["invitar-usuario"];
