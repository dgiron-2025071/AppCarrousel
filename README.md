# Carrousel

Aplicación corporativa de **Carrousel** para registrar jornadas, validar el marcaje con GPS y gestionar solicitudes de horas extras con aprobación en tiempo real.

El núcleo se diseñó desde el inicio para escalar a toda la empresa sin datos hardcodeados: la jerarquía de centros de costo y parques es dinámica y el aislamiento entre empresas vive en la base de datos.

## Stack tecnológico

| Capa | Tecnología | Estado |
|---|---|---|
| Aplicación móvil | Flutter 3.47.9 / Dart 3.13.7, Riverpod, Material 3 | Implementada (login, registro, dashboard, marcaje, horas extras, aprobaciones, horarios, equipo, reportes, configuración, perfil y scaffold web) |
| IDE móvil | Android Studio | Instalado en `C:\Program Files\Android\Android Studio` |
| Backend y base de datos | Supabase / PostgreSQL 17, RLS, Realtime | Migraciones `0001`-`0033` implementadas y validadas |
| Backend serverless | TypeScript sobre Deno (Supabase Edge Functions) | `invitar-usuario` implementada, verificada con `deno check` y 49 pasos de integración |
| Tooling | pnpm 12.16.1, Supabase CLI 3.0.0, Git, GitHub CLI | Instalado |
| Herramientas internas | `db-validation` (PostgreSQL portátil), `importar-ceco` (CSV → SQL idempotente), `front-pruebas` (interfaz independiente de API) y `verificar-backend` (preflight del proyecto desplegado) | Implementadas y probadas |
| Mapas y geolocalización | OpenStreetMap + `flutter_map`, GPS nativo (`geolocator`) | Implementado con `InteractiveFlag.none` |
| Distribución Android | APK directo | `flutter build apk --debug` validado |

## Principios de arquitectura

- **Backend primero:** esquema, integridad referencial y RLS antes de conectar el cliente.
- **Multiempresa lógico:** `empresas` es la raíz; centros de costo y parques se crean por administración, sin hardcodear datos.
- **Jerarquía dinámica:** centros auto-referenciados con `ruta uuid[]`, FK compuesta por empresa y triggers anti-ciclos.
- **Seguridad en el servidor:** rol, `empresa_id` y `centro_costo_id` viven en `app_metadata` del JWT. Solo `service_role` los escribe; el cliente nunca decide su rol.
- **RLS como última línea:** `anon` y `authenticated` no tienen privilegios por defecto; cada tabla otorga permisos explícitos por columna.
- **Antifraude geográfico:** el GPS nativo envía coordenadas y precisión; PostgreSQL valida la geocerca y guarda `entrada_dentro_geocerca` / `salida_dentro_geocerca`. El mapa es informativo y no permite gestos.

## Roles

Solo existen dos roles de negocio, definidos por el enum cerrado `public.rol_usuario`:

| Rol | Alcance |
|---|---|
| `empleado` | Marca su jornada, consulta sus horas y crea solicitudes de horas extras. |
| `admin` | Todo lo anterior y, además, ve las solicitudes de los especialistas de su subárbol para aprobarlas o rechazarlas. |

No existe autoelevación: `authenticated` solo tiene `SELECT` sobre `public.perfiles`; el rol y el alcance los materializa un trigger desde `app_metadata`, escrito únicamente con `service_role`.

## Estado del backend — MT-01

> MT-01 cerrada en `main` el 2026-11-11 con el merge [#39](https://github.com/dgiron-2025071/AppCarrousel/pull/39) (`894f2b5`). El endurecimiento posterior (`0016`-`0022` y la Edge Function de invitación) se liberó a `main` con el release MT-02 [#60](https://github.com/dgiron-2025071/AppCarrousel/pull/60) del 2026-11-16. Los únicos pendientes de MT-01 son ambientales: desplegar la Edge Function con credenciales reales y ejecutar `supabase db reset` cuando Docker/WSL2 esté disponible.

- [x] **0001** Bootstrap: extensiones, schema `private`, enum `rol_usuario`, helpers JWT, auditoría y endurecimiento de grants.
- [x] **0002** `empresas` + jerarquía dinámica de `centros_costo` + RLS por subárbol.
- [x] **0003** `parques` + geocerca + RLS por alcance.
- [x] **0004** `perfiles` + sincronización desde `app_metadata` + RLS.
- [x] **0005** `jornadas` + distancia haversine + validación de geocerca + Realtime.
- [x] **0006** `solicitudes_horas_extras` + revisión administrativa por trigger + Realtime.
- [x] **0007** Endurecimiento operativo: cierre de jornada con parque desactivado, marcaje solo en el subárbol, perfiles inactivos sin escritura y precisión GPS no negativa.
- [x] **0008** Revocación inmediata de lectura del equipo para un admin inactivo, sin esperar a que expire su JWT.
- [x] **0009** Cierre de jornadas olvidadas de más de 24 h, sin dejar al empleado atrapado con una jornada abierta.
- [x] **0010** Estado `cancelada` para que el especialista retire una solicitud enviada por error.
- [x] **0011** RLS y trigger de retiro: solo el dueño cancela una solicitud pendiente y el admin deja de poder revisarla.
- [x] **0012** Retención del historial: borrar una cuenta con jornadas o solicitudes se bloquea (`ON DELETE RESTRICT`); la baja de personal se hace desactivando el perfil.
- [x] **0013** Suspensión efectiva de empresas inactivas: `current_empresa_id()` falla cerrado y corta lectura y escritura del tenant de inmediato.
- [x] **0014** Revocación inmediata del rol admin: `es_admin()` exige que el perfil materializado siga siendo admin activo de la empresa activa, no solo el JWT.
- [x] **0015** Foto de la geocerca al entrar: la jornada congela latitud, longitud y radio del parque, y el cierre acepta la geocerca actual o la foto de entrada.
- [x] **0016** Integridad cross-tenant: las FK de empleado y revisor incluyen `empresa_id` y usan `ON DELETE RESTRICT`; borrar al revisor ya no pierde la evidencia de la revisión.
- [x] **0017** Revocación inmediata del alcance admin: `es_admin()` exige que el centro del perfil coincida con el del JWT; mover a un admin de subárbol surte efecto de inmediato.
- [x] **0018** Coherencia estricta de la revisión y solicitudes sin solape: aprobada/rechazada exigen revisor, cancelada cierra sin revisor, y un especialista no puede tener dos solicitudes vivas con rangos solapados.
- [x] **0019** Revisor administrador: un trigger valida que `revisado_por` sea un `admin` de la misma empresa y distinto del especialista, incluso en escrituras con `service_role`.
- [x] **0020** Revisor activo: la revisión también exige que el administrador siga activo; desactivarlo no invalida las revisiones que ya firmó.
- [x] **0021** Revalidación al reasignar: cambiar el especialista o la empresa de una solicitud vuelve a exigir un revisor admin activo y distinto del especialista.
- [x] **0022** Quitar los claims revoca el perfil: si `app_metadata` queda incompleto se desactiva el perfil existente, y restaurar los claims no reactiva una baja.
- [x] Arnés de validación con PostgreSQL 17.9 portátil y emulación de roles/`auth` de Supabase.
- [x] **384 pruebas automáticas OK, 0 fallos** (`pnpm --dir tools/db-validation test`).
- [x] **40 pruebas del importador de CECOs OK, 0 fallos** (`pnpm --dir tools/importar-ceco test`).
- [x] Invitación automática de administradores con Edge Function y `service_role` (`supabase/functions/invitar-usuario`).
- [x] Verificación estática de la Edge Function con `deno check`, `deno lint` y `deno fmt --check`.
- [x] **49 pasos de integración y 35 pruebas unitarias por capa de la Edge Function OK, 0 fallos** (`npx -y deno test -A supabase/functions/tests/*.ts`), con un Supabase falso local.
- [x] CI en GitHub Actions: `flutter analyze`, `flutter test`, arnés de PostgreSQL, importador de CECOs, front de pruebas, verificación del backend desplegado y verificaciones de la Edge Function en cada push y PR.
- [x] Front de pruebas independiente con 14 consultas, 17 acciones y consola genérica; sin credenciales persistidas y sin tocar Flutter ni la web existente.
- [ ] Despliegue y prueba de la Edge Function contra un proyecto Supabase real (requiere credenciales).
- [ ] Validación con `supabase db reset` y JWT reales de Supabase (requiere Docker/WSL2).

> El arnés levanta un PostgreSQL real y aplica las migraciones, pero emula los claims con `request.jwt.claims` y el esquema `auth`. La validación con JWT firmados por Supabase queda pendiente por no contar con Docker/WSL2 en el entorno.

### Flujo de aprovisionamiento

1. Un administrador autorizado genera una invitación con rol (`empleado` o `admin`) y alcance (`empresa_id`, `centro_costo_id`).
2. Una Edge Function con `service_role` crea el usuario en Supabase Auth y escribe esos valores en `app_metadata`.
3. El trigger `on_auth_user_sync_perfil` materializa `public.perfiles` al crear el usuario o al cambiar `app_metadata`.
4. RLS y los grants por columna impiden que el usuario modifique su rol o su alcance.

### Invitación de usuarios

La función `supabase/functions/invitar-usuario` recibe `email`, `nombre_completo`, `rol` y `centro_costo_id`, y:

- exige una sesión válida y un perfil **activo** con rol `admin`;
- toma `empresa_id` del perfil del administrador, nunca del cuerpo;
- comprueba que el centro destino esté en su subárbol (`ruta`) y en su empresa;
- invita por correo, escribe `app_metadata` con `service_role` y revierte el usuario si falla la asignación con un error confirmado;
- si GoTrue crea la cuenta pero falla el correo, recorre todas las páginas de `listUsers` (con techo duro y fallo cerrado) y limpia solo la cuenta huérfana del mismo correo creada en los últimos 10 minutos y sin `app_metadata.empresa_id`, sin tocar usuarios con claims;
- normaliza el correo a NFC y en minúsculas y rechaza caracteres de control;
- acota cada llamada a Auth/PostgREST con un plazo configurable (`AUTH_TIMEOUT_MS`) y responde `504` sin afirmar reversiones; si escribir `app_metadata` agota el plazo, no borra al usuario porque la escritura pudo haberse aplicado.

El detalle del contrato, la estructura por capas, los comandos de despliegue y el workflow manual de GitHub Actions están en [`supabase/functions/README.md`](supabase/functions/README.md). La guía para crear los datos iniciales, promover al primer admin y recorrer los flujos desde el navegador está en [`tools/front-pruebas/README.md`](tools/front-pruebas/README.md). La función está verificada con `deno check`, 49 pasos de integración contra un Supabase falso local (sesión, perfil, claims del token, empresa activa, jerarquía, validaciones, correo Unicode, invitación, rollback, reconciliación paginada de cuentas huérfanas, fallo del propio rollback, cabeceras de seguridad, identificador de petición, límite de cuerpo y timeouts con `504`) y 35 pruebas unitarias por capa (configuración, normalización, validación, JWT, clasificación de timeouts, respuestas, reconciliación, sesión, perfil, empresa, subárbol, invitación, claims, rollback y orden de consultas con clientes falsos); su despliegue y prueba contra un proyecto real quedan pendientes de configurar los secrets del repositorio.

## Estado del backend — MT-02

> MT-02 se integra a `develop` con el PR [#56](https://github.com/dgiron-2025071/AppCarrousel/pull/56) y se libera por partes a `main` desde el release [#60](https://github.com/dgiron-2025071/AppCarrousel/pull/60), con el último release [#110](https://github.com/dgiron-2025071/AppCarrousel/pull/110) del 2026-11-26. Las migraciones `0023`-`0033` se validan con el mismo arnés de PostgreSQL real y conservan las reglas de `0001`-`0022`.

- [x] **0023** `puestos` por empresa y `perfiles.puesto_id` materializado desde `app_metadata.puesto_id`. `centros_costo.jefe_id` designa al administrador responsable; `private.jefe_de_centro()` sube por `ruta` al jefe más cercano y `private.es_autorizador()` resuelve la cadena. El jefe debe ser un admin activo de la misma empresa, así que la firma de revisión de `0019`-`0021` sigue siendo válida.
- [x] **0024** Horario semanal por empleado y día ISO (`horarios`), zona horaria IANA y umbral de precisión GPS por empresa, con `private.fecha_local()` y `private.horario_del_dia()` para calcular llegadas y salidas.
- [x] **0025** Registro propio con código de empresa: `registros_pendientes` y las RPC `solicitar_registro`, `aprobar_registro` y `rechazar_registro`. El alta siempre nace como `empleado`; el admin asignador fija el centro dentro de su alcance y el trigger de Auth materializa el perfil.
- [x] **0026** CECOs adicionales por lugar (`parques_centros`): backfill del CECO principal, sincronización al mover el parque conservando las filas históricas, FK compuesta y `solicitudes_horas_extras.parque_id`. El formulario elige primero el lugar y luego un CECO habilitado para ese lugar.
- [x] **0027** Incidencias automáticas (`llegada_tarde`, `salida_temprana`, `parque_distinto`, `gps_impreciso`), historial inmutable `jornadas_ajustes` y RPC `ajustar_jornada` con motivo obligatorio. El ajuste administrativo no revalida la geocerca porque corrige tiempos, no marcajes.
- [x] **0028** Vistas `reporte_horas_extras` y `cumplimiento_jornadas` con `security_invoker = true` para heredar la RLS de las tablas base y permitir exportaciones sin lógica de permisos duplicada.
- [x] **0029** El alta sincroniza el nombre declarado a `user_metadata` dentro de `solicitar_registro`, para que el trigger del perfil use ese nombre y no el prefijo del correo. No toca `app_metadata` ni la autorización.
- [x] **0030** Puesto declarado al registrarse: `Especialista` o texto libre escrito por la persona (`Otro`). Se guarda en `registros_pendientes.puesto`, se conserva en los claims al aprobar y se materializa en `perfiles.puesto`. La RPC de dos argumentos sigue equivaliendo a `Especialista` para clientes antiguos.
- [x] **0031** Jefe del centro siempre vigente: dar de baja, degradar o mover de empresa al administrador designado limpia `centros_costo.jefe_id` sin bloquear la sincronización de `app_metadata`; el autorizador jerárquico sigue resolviendo con el ancestro más cercano.
- [x] **0032** Cerrar enviando solo coordenadas también calcula incidencias (el trigger AFTER ya no depende de que `salida_en` esté en el `SET`), con índices para las consultas por jornada y la FK compuesta de incidencias; la limpieza del jefe acota por empresa para usar su índice.
- [x] **0033** Las marcas internas de ajuste de jornada y sincronización de CECO principal dejan de ser GUCs configurables por el cliente: `private.sync_tokens` guarda tokens imprevisibles y solo las funciones `security definer` pueden marcarlos y validarlos.
- [x] Pruebas de estructura y funcionales: 12 tablas de negocio con RLS, cobertura de políticas por tabla, aislamiento cross-tenant, autorizador jerárquico, sincronización de puesto, registro por código, CECO por lugar, incidencias, inmutabilidad de ajustes y reportes con RLS.

## Aplicación móvil

La app arranca siempre en la pantalla de inicio de sesión: **no hay usuarios ni sesiones de ejemplo**. Toda cuenta debe existir previamente en Supabase Auth.

### Funcionalidad implementada

- **Login** con correo/contraseña, **creación de cuenta**, recuperación de contraseña y **Continuar con Google** (OAuth con PKCE y deep link).
- **Registro propio con código de empresa:** la cuenta recién creada solicita el alta declarando su puesto: `Especialista` o `Otro` con el texto que la persona escriba. Ve el estado pendiente con el puesto declarado, el motivo si fue rechazada y puede reintentarlo. Al aprobarse, la app refresca la sesión para cargar el perfil; el rol final siempre es `empleado`.
- **Dashboard del empleado** con horas de hoy, semana y mes calculadas en la zona horaria IANA de la empresa, jornada en curso y últimos marcajes; se actualiza con Realtime.
- **Marcaje de entrada/salida** con `flutter_map` + OpenStreetMap, GPS nativo y selección del parque. El mapa usa `InteractiveFlag.none`; la geocerca se valida en PostgreSQL. Si el parque se desactiva durante el turno, la app conserva ese parque para poder cerrar la jornada y no lo ofrece para nuevas entradas. Si el administrador mueve o redimensiona el parque, el cierre se valida contra la geocerca guardada al entrar, tanto en el chequeo local del cliente como en la base.
- **Horas extras:** rango de horas, lugar (parque) y centro de costo habilitado para ese lugar, más la justificación. El formulario elige primero el lugar y luego su CECO; la solicitud nace `pendiente`.
- **Historial propio** de solicitudes con estado, comentario del administrador y actualización en tiempo real. El especialista puede retirar una solicitud mientras siga pendiente; la cancelación conserva el historial.
- **Mi horario:** vista semanal de los siete días con turno, tolerancias y aviso de turno nocturno.
- **Aprobaciones del admin:** solicitudes del subárbol con nombre del especialista, justificación, lugar, centro de costo y comentario opcional al aprobar o rechazar. El resultado le llega al especialista por Realtime.
- **Altas con código de empresa (admin):** bandeja de `registros_pendientes` con el puesto declarado por cada solicitante; al aprobar solo se asigna un centro de costo del subárbol del administrador, igual que exige la RPC. La cuenta queda siempre como empleado y conserva el puesto declarado.
- **Jornadas del equipo (admin):** cumplimiento por jornada con horario programado, minutos de llegada tarde o salida temprana, incidencias automáticas y ajuste con motivo obligatorio. Cada tarjeta permite consultar el historial inmutable de correcciones, con motivo, valores anterior/nuevo y fecha.
- **Horarios del equipo (admin):** alta, edición y borrado del horario semanal por integrante y día ISO, con tolerancias de entrada y salida de 0 a 240 minutos, igual que la base.
- **Centros por lugar (admin):** habilitar CECOs adicionales por parque, activarlos o desactivarlos; el principal se conserva y solo se cambia desde el parque.
- **Configuración de la empresa (admin):** zona horaria IANA (validada por PostgreSQL) y umbral de precisión GPS (10–1000 m) que define cuándo un marcaje se reporta como impreciso.
- **Reportes (admin):** filtro por estado, totales de horas aprobadas y pendientes, y exportación CSV al portapapeles generada en dominio puro.
- **Apariencia:** tema claro, oscuro o automático desde el perfil, más un acceso directo en la barra superior para alternar claro/oscuro (sin persistencia en disco).
- **Navegación responsive:** `NavigationRail` lateral en web y en pantallas anchas (extendido desde 1100 px) y `NavigationBar` en móvil.
- **Perfil:** datos de la cuenta, cambio de contraseña y cierre de sesión.
- **Invitación de usuarios (admin):** correo, nombre, rol y centro de costo dentro de su subárbol. La pantalla consume la Edge Function `invitar-usuario`, muestra los errores del servidor y calcula el subárbol con la jerarquía dinámica de `centros_costo` (sin datos hardcodeados).

### Estructura

```text
apps/mobile/lib/
├── app/             # raíz de la app (tema, localización, puerta de sesión)
├── core/            # configuración, tema, errores, utilidades y Supabase
└── features/
    ├── auth/        # domain (entidades, contratos, casos de uso) / data / presentation
    ├── registro/    # alta propia con código de empresa
    ├── catalogo/    # centros de costo y parques
    ├── jornada/     # marcaje, jornadas y utilidades de geocerca
    ├── solicitudes/ # horas extras del especialista
    ├── horario/     # horario semanal propio y del equipo
    ├── equipo/      # altas, jornadas, horarios, CECOs por lugar y reportes (admin)
    ├── configuracion/ # zona horaria y umbral de GPS de la empresa (admin)
    ├── admin/       # aprobaciones, invitaciones y controladores
    ├── dashboard/   # resumen del empleado
    ├── perfil/      # cuenta y sesión
    └── shell/       # navegación y puerta de sesión
```

Cada módulo respeta la misma dirección de dependencias: `presentation` → `domain`,
`data` → `domain`. El dominio no importa Supabase ni Flutter; las entidades son
puras y los mapeos de filas viven en `data/mappers`. Los providers de Riverpod
se exponen por módulo y `main.dart` solo inicializa Supabase y monta la app.

### Herramientas

```text
tools/
├── db-validation/       # PostgreSQL 17.9 portátil + emulación de Supabase
├── importar-ceco/       # CSV de centros de costo → SQL idempotente
├── front-pruebas/       # interfaz web independiente para probar la API
└── verificar-backend/   # preflight de un proyecto Supabase desplegado
```

`tools/importar-ceco` no versiona datos reales: `datos/`, `salida/` y
`*.local.csv` están ignorados. Solo se publica un CSV ficticio en
`ejemplo/centros-ejemplo.csv`.

## Configuración de la app

Las credenciales se inyectan en tiempo de compilación; nunca se versionan:

```bash
cd apps/mobile
flutter run \
  --dart-define=SUPABASE_URL=https://tu-proyecto.supabase.co \
  --dart-define=SUPABASE_ANON_KEY=tu-clave-publica
```

Si faltan las credenciales, la app muestra una pantalla de configuración con el comando exacto y no intenta conectarse.

### Supabase Auth

1. Habilita el proveedor **Google** en `Authentication > Providers`.
2. Autoriza el redirect `io.supabase.carrousel://login-callback` en `Authentication > URL Configuration`.
3. Para recuperación de contraseña, el correo debe regresar a ese mismo deep link. El intent-filter ya está declarado en `apps/mobile/android/app/src/main/AndroidManifest.xml`.

### Android

- Permisos declarados: `INTERNET`, `ACCESS_FINE_LOCATION` y `ACCESS_COARSE_LOCATION` (solo ubicación en primer plano).
- Label visible: **Carrousel**.
- Application ID: `com.empresacarrousel.carrousel_app`.

### Web

```bash
cd apps/mobile
flutter build web --release
```

El menú lateral y el cambio rápido de tema están en `home_shell.dart`. Los
metadatos de `web/index.html` y `web/manifest.json` usan la identidad Carrousel
y apuntan a los iconos generados en `web/icons`.

## Validación de la base de datos

El arnés vive en `tools/db-validation` y usa `embedded-postgres` para ejecutar PostgreSQL 17.9 portátil sin Docker:

```bash
pnpm --dir tools/db-validation test
```

Cubre jerarquía dinámica y anti-ciclos, aislamiento por empresa, RLS de perfiles/centros/parques/jornadas/solicitudes, no autoelevación, geocerca con tolerancia GPS, una sola jornada abierta, coherencia de la revisión y prohibición de revisar solicitudes propias o ya revisadas. Las migraciones `0007`-`0022` añaden pruebas para el cierre de jornada con parque desactivado, el marcaje fuera del subárbol, los perfiles inactivos, la precisión GPS negativa, la revocación inmediata de lectura para un admin desactivado, el cierre de una jornada olvidada de más de 24 h, el retiro de solicitudes propias, la retención del historial ante el borrado de cuentas, el corte inmediato de acceso para una empresa inactiva, la degradación inmediata de un administrador, el cierre con una geocerca movida o redimensionada durante el turno, la integridad cross-tenant del empleado y del revisor, la revocación inmediata del alcance de un admin movido de subárbol, el rechazo de solicitudes de horas extras solapadas, la firma de la revisión por un administrador activo de la empresa, la revalidación del revisor al reasignar la solicitud y la revocación del perfil al quitar los claims. Las migraciones `0023`-`0033` suman puestos y autorizador jerárquico, horarios con zona horaria y umbral GPS, registro por código de empresa con sincronización del nombre visible, CECOs por lugar, incidencias y ajustes inmutables, reportes con RLS, el puesto declarado por la persona al registrarse, la limpieza del jefe de centro cuando deja de ser admin activo y el recálculo de incidencias al cerrar con solo coordenadas, además de los tokens internos que impiden falsificar el ajuste de jornada o el CECO principal. Además, el arnés falla si una tabla pública nueva no habilita RLS, si `anon` recibe escritura de tabla o de columna, si `authenticated` recibe `UPDATE` de tabla o de las columnas de rol/empresa/centro en `perfiles`, si faltan o cambian los índices que sostienen RLS y reportes (perfiles, centros de costo, parques, CECOs por lugar, jornadas, solicitudes, registros, incidencias, ajustes, horarios y puestos) o la restricción de exclusión `solicitudes_sin_solape`, si una migración declara un índice que no termina creado, si una función `SECURITY DEFINER` no fija `search_path`, si alguna función de `public`/`private` queda ejecutable por `PUBLIC`/`anon` o si una vista pública no usa `security_invoker`. También contrasta las columnas que consumen la app móvil y el front de pruebas contra el catálogo real: si una migración renombra o elimina una columna usada, la suite falla aunque ninguna prueba funcional toque esa consulta. Pruebas negativas revertidas confirman que esas reglas detectan la regresión. Resultado actual: **384 pruebas OK, 0 fallos**.

La app Flutter se valida con `flutter analyze` y **125 pruebas** (`flutter test`) que cubren desde mappers y reglas de dominio hasta widgets de marcaje, formularios, aprobaciones, subárboles, autenticación, perfil, horario del empleado, configuración de empresa, navegación web de `HomeShell`, resumen por zona horaria y un guard de dependencias entre capas. El workflow `.github/workflows/validacion.yml` ejecuta todas estas comprobaciones en cada push y pull request.

El SQL del importador de centros de costo se ejecuta en el mismo PostgreSQL real:

```bash
pnpm --dir tools/importar-ceco test
```

Cubre normalización de códigos, parser CSV, duplicados, ciclos, padres faltantes, opciones repetidas y el contrato idempotente del SQL; el arnés de base de datos comprueba además creación, jerarquía, renombrado, repetición sin duplicados y rollback completo. Ver [`tools/importar-ceco/README.md`](tools/importar-ceco/README.md).

La Edge Function se verifica sin desplegarla:

```bash
npx -y deno check supabase/functions/invitar-usuario/*.ts supabase/functions/tests/*.ts
npx -y deno lint supabase/functions/invitar-usuario/*.ts supabase/functions/tests/*.ts
npx -y deno fmt --check supabase/functions/invitar-usuario/*.ts supabase/functions/tests/*.ts
npx -y deno test -A supabase/functions/tests/*.ts
```

Las pruebas de integración levantan un servidor que emula Supabase Auth/PostgREST y ejecutan la función en un puerto libre. Cubren CORS, cabeceras de seguridad, identificador de petición por respuesta, límite de cuerpo (`413`), sesión, perfil, claims del token, validaciones del cuerpo, empresa y subárbol, invitación de empleado/admin, correo duplicado, error de envío, rollback al fallar `app_metadata`, reconciliación paginada de huérfanas y timeouts con `504`. El mismo Workflow aplica `deno check`, `deno lint` y `deno fmt --check` a la función y a su arnés. Resultado actual: **49 pruebas OK, 0 fallos**.

### Verificación del proyecto desplegado

`tools/verificar-backend` comprueba un proyecto Supabase real **sin Docker** con la URL y la clave pública (anon/publishable). Valida que Auth responda, que existan las 12 tablas, las 2 vistas, las 4 RPC y la Edge Function `invitar-usuario`, y que `anon` siga sin poder leer filas ni ejecutar RPC de negocio:

```powershell
$env:SUPABASE_URL = "https://TU-PROYECTO.supabase.co"
$env:SUPABASE_ANON_KEY = "TU-ANON-KEY"
node tools/verificar-backend/index.mjs
Remove-Item Env:SUPABASE_URL, Env:SUPABASE_ANON_KEY
```

La herramienta nunca acepta `service_role`, no guarda credenciales y solo hace lecturas o llamadas que deben ser rechazadas. Sus pruebas (`contrato` y `verificar`) se ejecutan en CI sin red ni secretos. Ver [`tools/verificar-backend/README.md`](tools/verificar-backend/README.md).

## Historial de cambios

| Fecha | Entrega | Rama | PR | Estado | Validación |
|---|---|---|---|---|---|
| 2026-11-05 | Migración `0001` — bootstrap de extensiones y helpers de seguridad | `dgiron-2025071` | [#2](https://github.com/dgiron-2025071/AppCarrousel/pull/2) | Mergeado a `develop` | Revisión estática |
| 2026-11-05 | README con stack, estado y bitácora | `dgiron-2025071` | [#3](https://github.com/dgiron-2025071/AppCarrousel/pull/3) | Mergeado a `develop` | — |
| 2026-11-05 | Scaffold Flutter en `apps/mobile` | `dgiron-2025071` | [#4](https://github.com/dgiron-2025071/AppCarrousel/pull/4) | Mergeado a `develop` | `flutter analyze` |
| 2026-11-05 | Pantalla de botones (preview) | `dgiron-2025071` | [#5](https://github.com/dgiron-2025071/AppCarrousel/pull/5) | Mergeado a `develop` | `flutter analyze` + APK debug |
| 2026-11-05 | README: estado del móvil y entorno | `dgiron-2025071` | [#6](https://github.com/dgiron-2025071/AppCarrousel/pull/6) | Mergeado a `develop` | — |
| 2026-11-05 | Migración `0002` — empresas y centros de costo | `dgiron-2025071` | [#7](https://github.com/dgiron-2025071/AppCarrousel/pull/7) | Mergeado a `develop` | Revisión estática |
| 2026-11-05 | README: registrar migración `0002` | `dgiron-2025071` | [#8](https://github.com/dgiron-2025071/AppCarrousel/pull/8) | Mergeado a `develop` | — |
| 2026-11-05 | Migración `0003` — parques y geocerca | `dgiron-2025071` | [#9](https://github.com/dgiron-2025071/AppCarrousel/pull/9) | Mergeado a `develop` | Revisión estática |
| 2026-11-05 | README: registrar migración `0003` | `dgiron-2025071` | [#10](https://github.com/dgiron-2025071/AppCarrousel/pull/10) | Mergeado a `develop` | — |
| 2026-11-05 | Migración `0004` — perfiles y roles | `dgiron-2025071` | [#11](https://github.com/dgiron-2025071/AppCarrousel/pull/11) | Mergeado a `develop` | Revisión estática |
| 2026-11-05 | README: registrar migración `0004` y cierre del esquema | `dgiron-2025071` | [#12](https://github.com/dgiron-2025071/AppCarrousel/pull/12) | Mergeado a `develop` | — |
| 2026-11-05 | README: historial y deuda de validación | `dgiron-2025071` | [#13](https://github.com/dgiron-2025071/AppCarrousel/pull/13) | Mergeado a `develop` | — |
| 2026-11-06 | Roles `empleado`/`admin` y correcciones de jerarquía | `dgiron-2025071` | [#15](https://github.com/dgiron-2025071/AppCarrousel/pull/15) | Mergeado a `develop` | Revisión estática |
| 2026-11-06 | Arnés de validación con PostgreSQL portátil | `dgiron-2025071` | [#16](https://github.com/dgiron-2025071/AppCarrousel/pull/16) | Mergeado a `develop` | 144 pruebas |
| 2026-11-06 | Migración `0005` — jornadas y geocerca | `dgiron-2025071` | [#17](https://github.com/dgiron-2025071/AppCarrousel/pull/17) | Mergeado a `develop` | 144 pruebas OK |
| 2026-11-06 | Migración `0006` — horas extras y aprobación | `dgiron-2025071` | [#18](https://github.com/dgiron-2025071/AppCarrousel/pull/18) | Mergeado a `develop` | 144 pruebas OK |
| 2026-11-06 | App Flutter conectada a Supabase + Edge Function de invitación | `dgiron-2025071` | [#19](https://github.com/dgiron-2025071/AppCarrousel/pull/19) | Mergeado a `develop` | `flutter analyze`, APK debug, `deno check` |
| 2026-11-09 | Pruebas de integración de la Edge Function de invitación | `dgiron-2025071` | [#21](https://github.com/dgiron-2025071/AppCarrousel/pull/21) | Mergeado a `develop` | 21 pruebas Deno OK |
| 2026-11-09 | Finales de línea LF para validaciones reproducibles | `dgiron-2025071` | [#22](https://github.com/dgiron-2025071/AppCarrousel/pull/22) | Mergeado a `develop` | `deno fmt --check` |
| 2026-11-09 | Pantalla de invitación de usuarios para administradores | `dgiron-2025071` | [#23](https://github.com/dgiron-2025071/AppCarrousel/pull/23) | Mergeado a `develop` | `flutter analyze`, 5 pruebas, APK debug |
| 2026-11-09 | Pruebas de invitación y subárboles en Flutter | `dgiron-2025071` | [#25](https://github.com/dgiron-2025071/AppCarrousel/pull/25) | Mergeado a `develop` | 18 pruebas, `flutter analyze`, APK debug |
| 2026-11-09 | Migración `0007` — endurecimiento operativo del backend | `dgiron-2025071` | [#26](https://github.com/dgiron-2025071/AppCarrousel/pull/26) | Mergeado a `develop` | 155 pruebas OK |
| 2026-11-09 | Migración `0008` — revocación de lectura para admin inactivo | `dgiron-2025071` | [#28](https://github.com/dgiron-2025071/AppCarrousel/pull/28) | Mergeado a `develop` | 159 pruebas OK |
| 2026-11-10 | Migración `0009` — cierre de jornadas olvidadas | `dgiron-2025071` | [#30](https://github.com/dgiron-2025071/AppCarrousel/pull/30) | Mergeado a `develop` | 160 pruebas OK |
| 2026-11-10 | Migraciones `0010`/`0011` — retiro de solicitudes pendientes | `dgiron-2025071` | [#31](https://github.com/dgiron-2025071/AppCarrousel/pull/31) | Mergeado a `develop` | 166 pruebas OK |
| 2026-11-11 | App: cierre de jornada si el parque se desactiva | `dgiron-2025071` | [#34](https://github.com/dgiron-2025071/AppCarrousel/pull/34) | Mergeado a `develop` | `flutter analyze`, 28 pruebas |
| 2026-11-11 | Migración `0012` — retención del historial laboral | `dgiron-2025071` | [#35](https://github.com/dgiron-2025071/AppCarrousel/pull/35) | Mergeado a `develop` | 169 pruebas OK |
| 2026-11-11 | Migración `0013` — suspensión de empresas inactivas | `dgiron-2025071` | [#36](https://github.com/dgiron-2025071/AppCarrousel/pull/36) | Mergeado a `develop` | 180 pruebas OK |
| 2026-11-11 | Migración `0014` — revocación inmediata del rol admin | `dgiron-2025071` | [#37](https://github.com/dgiron-2025071/AppCarrousel/pull/37) | Mergeado a `develop` | 186 pruebas OK |
| 2026-11-11 | Migración `0015` — foto de la geocerca al abrir la jornada | `dgiron-2025071` | [#38](https://github.com/dgiron-2025071/AppCarrousel/pull/38) | Mergeado a `develop` | 194 pruebas OK |
| 2026-11-11 | MT-01 — backend robusto (`0012`–`0015`) | `develop` | [#39](https://github.com/dgiron-2025071/AppCarrousel/pull/39) | Mergeado a `main` | 194 DB + 28 Flutter + 21 Deno |
| 2026-11-11 | Migración `0016` — integridad cross-tenant y evidencia de revisión | `dgiron-2025071` | [#41](https://github.com/dgiron-2025071/AppCarrousel/pull/41) | Mergeado a `develop` | 199 pruebas OK |
| 2026-11-11 | Migración `0017` — revocación inmediata del alcance admin | `dgiron-2025071` | [#42](https://github.com/dgiron-2025071/AppCarrousel/pull/42) | Mergeado a `develop` | 203 pruebas OK |
| 2026-11-12 | Edge Function `invitar-usuario` — bloqueo de empresas suspendidas | `dgiron-2025071` | [#44](https://github.com/dgiron-2025071/AppCarrousel/pull/44) | Mergeado a `develop` | 24 pasos Deno OK |
| 2026-11-12 | Migración `0018` — coherencia de revisión y horas extras sin solape | `dgiron-2025071` | [#45](https://github.com/dgiron-2025071/AppCarrousel/pull/45) | Mergeado a `develop` | 215 pruebas OK |
| 2026-11-12 | Migración `0019` — la revisión solo la firma un admin | `dgiron-2025071` | [#46](https://github.com/dgiron-2025071/AppCarrousel/pull/46) | Mergeado a `develop` | 218 pruebas OK |
| 2026-11-12 | Migración `0020` — la revisión exige un admin activo | `dgiron-2025071` | [#47](https://github.com/dgiron-2025071/AppCarrousel/pull/47) | Mergeado a `develop` | 220 pruebas OK |
| 2026-11-12 | Migración `0021` — revalidación del revisor al reasignar | `dgiron-2025071` | [#48](https://github.com/dgiron-2025071/AppCarrousel/pull/48) | Mergeado a `develop` | 222 pruebas OK |
| 2026-11-12 | Edge Function `invitar-usuario` - claims vigentes del administrador | `dgiron-2025071` | [#49](https://github.com/dgiron-2025071/AppCarrousel/pull/49) | Mergeado a `develop` | 27 pasos Deno OK |
| 2026-11-12 | Edge Function `invitar-usuario` - claims del token, no del registro actual | `dgiron-2025071` | [#50](https://github.com/dgiron-2025071/AppCarrousel/pull/50) | Mergeado a `develop` | 31 pasos Deno OK |
| 2026-11-12 | Migración `0022` — quitar los claims desactiva el perfil | `dgiron-2025071` | [#51](https://github.com/dgiron-2025071/AppCarrousel/pull/51) | Mergeado a `develop` | 225 pruebas OK |
| 2026-11-12 | Arnés — invariantes de RLS, `anon` y `SECURITY DEFINER` | `dgiron-2025071` | [#52](https://github.com/dgiron-2025071/AppCarrousel/pull/52) | Mergeado a `develop` | 228 pruebas OK |
| 2026-11-12 | Arnés — funciones no ejecutables por `PUBLIC`/`anon` | `dgiron-2025071` | [#53](https://github.com/dgiron-2025071/AppCarrousel/pull/53) | Mergeado a `develop` | 229 pruebas OK |
| 2026-11-13 | App Flutter — Clean Architecture por módulos | `dgiron-2025071` | [#55](https://github.com/dgiron-2025071/AppCarrousel/pull/55) | Mergeado a `develop` | `flutter analyze`, 28 pruebas |
| 2026-11-13 | Backend MT-02 — autorizador, horarios, registro, CECO por lugar, incidencias y reportes | `dgiron-2025071` | [#56](https://github.com/dgiron-2025071/AppCarrousel/pull/56) | Mergeado a `develop` | 330 pruebas OK |
| 2026-11-16 | `tools/importar-ceco` — CSV a SQL idempotente | `dgiron-2025071` | [#57](https://github.com/dgiron-2025071/AppCarrousel/pull/57) | Mergeado a `develop` | 25 pruebas Node, 337 de base de datos |
| 2026-11-16 | App Flutter — equipo, horarios, reportes, tema y navegación responsive | `dgiron-2025071` | [#59](https://github.com/dgiron-2025071/AppCarrousel/pull/59) | Mergeado a `develop` | `flutter analyze`, 58 pruebas |
| 2026-11-16 | Release MT-02 - importador de CECO y app de jornadas | `develop` | [#60](https://github.com/dgiron-2025071/AppCarrousel/pull/60) | Mergeado a `main` | `flutter analyze`, 58 pruebas, 25 Node |
| 2026-11-16 | App Flutter - registro propio con código de empresa y nombre visible | `dgiron-2025071` | [#61](https://github.com/dgiron-2025071/AppCarrousel/pull/61) | Mergeado a `develop` | `flutter analyze`, 65 pruebas, 338 DB |
| 2026-11-16 | Release MT-02 - registro propio con código de empresa | `develop` | [#62](https://github.com/dgiron-2025071/AppCarrousel/pull/62) | Mergeado a `main` | `flutter analyze`, 65 pruebas, 338 DB |
| 2026-11-17 | App Flutter - puestos y configuración de empresa | `dgiron-2025071` | [#63](https://github.com/dgiron-2025071/AppCarrousel/pull/63) | Mergeado a `develop` | `flutter analyze`, 74 pruebas |
| 2026-11-17 | Release MT-02 - puestos y configuración de empresa | `develop` | [#64](https://github.com/dgiron-2025071/AppCarrousel/pull/64) | Mergeado a `main` | `flutter analyze`, 74 pruebas |
| 2026-11-17 | App Flutter - historial de ajustes de jornada | `dgiron-2025071` | [#65](https://github.com/dgiron-2025071/AppCarrousel/pull/65) | Mergeado a `develop` | `flutter analyze`, 78 pruebas |
| 2026-11-17 | Release MT-02 - historial de ajustes de jornada | `develop` | [#66](https://github.com/dgiron-2025071/AppCarrousel/pull/66) | Mergeado a `main` | `flutter analyze`, 78 pruebas |
| 2026-11-17 | App Flutter - puesto declarado al registrarse | `dgiron-2025071` | [#67](https://github.com/dgiron-2025071/AppCarrousel/pull/67) | Mergeado a `develop` | `flutter analyze`, 77 pruebas, 345 DB |
| 2026-11-17 | Release MT-02 - puesto declarado al registrarse | `develop` | [#68](https://github.com/dgiron-2025071/AppCarrousel/pull/68) | Mergeado a `main` | `flutter analyze`, 77 pruebas, 345 DB |
| 2026-11-17 | App Flutter — scaffold web con menú lateral y tema claro/oscuro | `dgiron-2025071` | [#69](https://github.com/dgiron-2025071/AppCarrousel/pull/69) | Mergeado a `develop` | `flutter analyze`, 77 pruebas, build web |
| 2026-11-17 | Release MT-02 — scaffold web con menú lateral y tema claro/oscuro | `develop` | [#70](https://github.com/dgiron-2025071/AppCarrousel/pull/70) | Mergeado a `main` | `flutter analyze`, 77 pruebas, build web |
| 2026-11-17 | Cobertura de validación — umbral GPS 10–1000 y shell responsive | `dgiron-2025071` | [#71](https://github.com/dgiron-2025071/AppCarrousel/pull/71) | Mergeado a `develop` | `flutter analyze`, 81 pruebas, 346 DB |
| 2026-11-17 | Release MT-02 — cobertura de validación y documentación | `develop` | [#72](https://github.com/dgiron-2025071/AppCarrousel/pull/72) | Mergeado a `main` | `flutter analyze`, 81 pruebas, 346 DB |
| 2026-11-17 | Cobertura de UI — geocerca congelada, formulario de horas extras y aprobación con comentario | `dgiron-2025071` | [#73](https://github.com/dgiron-2025071/AppCarrousel/pull/73) | Mergeado a `develop` | `flutter analyze`, 94 pruebas, 346 DB |
| 2026-11-17 | Release MT-02 — cobertura de UI y geocerca congelada en el cliente | `develop` | [#74](https://github.com/dgiron-2025071/AppCarrousel/pull/74) | Mergeado a `main` | `flutter analyze`, 94 pruebas, 346 DB |
| 2026-11-17 | Correcciones de alcance, zona horaria y tolerancias; CI y documentación | `dgiron-2025071` | [#75](https://github.com/dgiron-2025071/AppCarrousel/pull/75) | Mergeado a `develop` | `flutter analyze`, 102 pruebas, 346 DB, CI |
| 2026-11-17 | Release MT-02 — correcciones de alcance, zona horaria y CI | `develop` | [#76](https://github.com/dgiron-2025071/AppCarrousel/pull/76) | Mergeado a `main` | `flutter analyze`, 102 pruebas, 346 DB, CI |
| 2026-11-17 | Baja y cobertura — validadores compartidos, estados derivados y pruebas de UI | `dgiron-2025071` | [#77](https://github.com/dgiron-2025071/AppCarrousel/pull/77) | Mergeado a `develop` | `flutter analyze`, 123 pruebas, 346 DB, CI |
| 2026-11-17 | Release MT-02 — baja y cobertura de validadores, estados y UI | `develop` | [#78](https://github.com/dgiron-2025071/AppCarrousel/pull/78) | Mergeado a `main` | `flutter analyze`, 123 pruebas, 346 DB, CI |
| 2026-11-17 | Cobertura de la navegación web de `HomeShell` | `dgiron-2025071` | [#79](https://github.com/dgiron-2025071/AppCarrousel/pull/79) | Mergeado a `develop` | `flutter analyze`, 124 pruebas, 346 DB, CI |
| 2026-11-17 | Release MT-02 — cobertura de la navegación web | `develop` | [#80](https://github.com/dgiron-2025071/AppCarrousel/pull/80) | Mergeado a `main` | `flutter analyze`, 124 pruebas, 346 DB, CI |
| 2026-11-18 | Workflow manual de despliegue de la Edge Function | `dgiron-2025071` | [#81](https://github.com/dgiron-2025071/AppCarrousel/pull/81) | Mergeado a `develop` | YAML válido, sin secretos versionados, CI |
| 2026-11-18 | Release MT-02 — workflow manual de despliegue | `develop` | [#82](https://github.com/dgiron-2025071/AppCarrousel/pull/82) | Mergeado a `main` | YAML válido, sin secretos versionados, CI |
| 2026-11-18 | Guard de arquitectura por capas en `flutter test` | `dgiron-2025071` | [#83](https://github.com/dgiron-2025071/AppCarrousel/pull/83) | Mergeado a `develop` | `flutter analyze`, 125 pruebas, 346 DB, CI |
| 2026-11-18 | Release MT-02 — guard de arquitectura por capas | `develop` | [#84](https://github.com/dgiron-2025071/AppCarrousel/pull/84) | Mergeado a `main` | `flutter analyze`, 125 pruebas, 346 DB, CI |
| 2026-11-19 | Plantilla segura de `supabase/config.toml` y ignore de claves locales | `dgiron-2025071` | [#85](https://github.com/dgiron-2025071/AppCarrousel/pull/85) | Mergeado a `develop` | CLI 3.0.0 parsea la plantilla, sin secretos, CI |
| 2026-11-19 | Release MT-02 — plantilla local de Supabase | `develop` | [#86](https://github.com/dgiron-2025071/AppCarrousel/pull/86) | Mergeado a `main` | CLI 3.0.0 parsea la plantilla, sin secretos, CI |
| 2026-11-20 | Auditoría de backend — importador seguro, jefe vigente, rollback y CI de deploy | `dgiron-2025071` | [#87](https://github.com/dgiron-2025071/AppCarrousel/pull/87) | Mergeado a `develop` | 354 DB, 27 importador, 33 pasos Deno, CI |
| 2026-11-20 | Release MT-02 — auditoría de backend y endurecimiento | `develop` | [#88](https://github.com/dgiron-2025071/AppCarrousel/pull/88) | Mergeado a `main` | 354 DB, 27 importador, 33 pasos Deno, CI |
| 2026-11-23 | Auditoría de backend — huérfanos de invitación, incidencias al cerrar e importador seguro | `dgiron-2025071` | [#89](https://github.com/dgiron-2025071/AppCarrousel/pull/89) | Mergeado a `develop` | 359 DB, 32 importador, 36 pasos Deno, CI |
| 2026-11-23 | Release MT-02 — reconciliación de invitaciones e índices de incidencias | `develop` | [#90](https://github.com/dgiron-2025071/AppCarrousel/pull/90) | Mergeado a `main` | 359 DB, 32 importador, 36 pasos Deno, CI |
| 2026-11-23 | Backend — tokens de sincronización, paginación de invitaciones e importador acotado | `dgiron-2025071` | [#91](https://github.com/dgiron-2025071/AppCarrousel/pull/91) | Mergeado a `develop` | 366 DB, 38 importador, 40 pasos Deno, CI |
| 2026-11-23 | Release MT-02 — tokens de sincronización, paginación de invitaciones e importador acotado | `develop` | [#92](https://github.com/dgiron-2025071/AppCarrousel/pull/92) | Mergeado a `main` | 366 DB, 38 importador, 40 pasos Deno, CI |
| 2026-11-23 | Backend — timeout de Auth y mapeo a `504` | `dgiron-2025071` | [#93](https://github.com/dgiron-2025071/AppCarrousel/pull/93) | Mergeado a `develop` | 366 DB, 38 importador, 47 pasos Deno, CI |
| 2026-11-23 | Release MT-02 — timeout de Auth y mapeo a `504` | `develop` | [#94](https://github.com/dgiron-2025071/AppCarrousel/pull/94) | Mergeado a `main` | 366 DB, 38 importador, 47 pasos Deno, CI |
| 2026-11-23 | Backend — invariantes fail-closed, opciones repetidas y CI del arnés | `dgiron-2025071` | [#95](https://github.com/dgiron-2025071/AppCarrousel/pull/95) | Mergeado a `develop` | 370 DB, 40 importador, 47 pasos Deno, CI |
| 2026-11-23 | Release MT-02 — invariantes fail-closed y herramientas seguras | `develop` | [#96](https://github.com/dgiron-2025071/AppCarrousel/pull/96) | Mergeado a `main` | 370 DB, 40 importador, 47 pasos Deno, CI |
| 2026-11-24 | Backend — Edge Function organizada por capas | `dgiron-2025071` | [#97](https://github.com/dgiron-2025071/AppCarrousel/pull/97) | Mergeado a `develop` | 370 DB, 40 importador, 47 pasos Deno, CI |
| 2026-11-24 | Release MT-02 — Edge Function organizada por capas | `develop` | [#98](https://github.com/dgiron-2025071/AppCarrousel/pull/98) | Mergeado a `main` | 370 DB, 40 importador, 47 pasos Deno, CI |
| 2026-11-24 | Backend — pruebas unitarias por capa de la Edge Function | `dgiron-2025071` | [#99](https://github.com/dgiron-2025071/AppCarrousel/pull/99) | Mergeado a `develop` | 370 DB, 40 importador, 47 pasos + 10 unitarias Deno, CI |
| 2026-11-24 | Release MT-02 — pruebas unitarias por capa de la Edge Function | `develop` | [#100](https://github.com/dgiron-2025071/AppCarrousel/pull/100) | Mergeado a `main` | 370 DB, 40 importador, 47 pasos + 10 unitarias Deno, CI |
| 2026-11-24 | Backend — pruebas unitarias de autorización y servicio | `dgiron-2025071` | [#101](https://github.com/dgiron-2025071/AppCarrousel/pull/101) | Mergeado a `develop` | 370 DB, 40 importador, 47 pasos + 29 unitarias Deno, CI |
| 2026-11-24 | Release MT-02 — pruebas unitarias de autorización y servicio | `develop` | [#102](https://github.com/dgiron-2025071/AppCarrousel/pull/102) | Mergeado a `main` | 370 DB, 40 importador, 47 pasos + 29 unitarias Deno, CI |
| 2026-11-25 | Backend — invariantes de índices para RLS y reportes | `dgiron-2025071` | [#103](https://github.com/dgiron-2025071/AppCarrousel/pull/103) | Mergeado a `develop` | 379 DB, 40 importador, 47 pasos + 29 unitarias Deno, CI |
| 2026-11-25 | Release MT-02 — invariantes de índices para RLS y reportes | `develop` | [#104](https://github.com/dgiron-2025071/AppCarrousel/pull/104) | Mergeado a `main` | 379 DB, 40 importador, 47 pasos + 29 unitarias Deno, CI |
| 2026-11-25 | Backend — pruebas unitarias de la configuración | `dgiron-2025071` | [#105](https://github.com/dgiron-2025071/AppCarrousel/pull/105) | Mergeado a `develop` | 379 DB, 40 importador, 47 pasos + 34 unitarias Deno, CI |
| 2026-11-25 | Release MT-02 — pruebas de configuración | `develop` | [#106](https://github.com/dgiron-2025071/AppCarrousel/pull/106) | Mergeado a `main` | 379 DB, 40 importador, 47 pasos + 34 unitarias Deno, CI |
| 2026-11-25 | Backend — verificar índices declarados en migraciones | `dgiron-2025071` | [#107](https://github.com/dgiron-2025071/AppCarrousel/pull/107) | Mergeado a `develop` | 381 DB, 40 importador, 47 pasos + 34 unitarias Deno, CI |
| 2026-11-25 | Release MT-02 — verificar índices declarados | `develop` | [#108](https://github.com/dgiron-2025071/AppCarrousel/pull/108) | Mergeado a `main` | 381 DB, 40 importador, 47 pasos + 34 unitarias Deno, CI |
| 2026-11-26 | Front de pruebas independiente para la API | `dgiron-2025071` | [#109](https://github.com/dgiron-2025071/AppCarrousel/pull/109) | Mergeado a `develop` | 381 DB, 40 importador, 47 pasos + 34 unitarias Deno, front 14+17, CI |
| 2026-11-26 | Release MT-02 — front de pruebas independiente | `develop` | [#110](https://github.com/dgiron-2025071/AppCarrousel/pull/110) | Mergeado a `main` | 381 DB, 40 importador, 47 pasos + 34 unitarias Deno, front 14+17, CI |
| 2026-12-01 | Verificación del backend desplegado sin Docker | `dgiron-2025071` | [#111](https://github.com/dgiron-2025071/AppCarrousel/pull/111) | Mergeado a `develop` | 381 DB, 40 importador, 47 pasos + 34 unitarias Deno, front 14+17, verificador 20, CI |
| 2026-12-01 | Release MT-02 — verificación del backend desplegado | `develop` | [#112](https://github.com/dgiron-2025071/AppCarrousel/pull/112) | Mergeado a `main` | 381 DB, 40 importador, 47 pasos + 34 unitarias Deno, front 14+17, verificador 20, CI |
| 2026-12-04 | Backend — contrato de columnas de los clientes y endurecimiento de la función | `dgiron-2025071` | [#115](https://github.com/dgiron-2025071/AppCarrousel/pull/115) | Mergeado a `develop` | 384 DB, 40 importador, 49 pasos + 35 unitarias Deno, front 14+17, verificador 20, CI |
| 2026-12-04 | Release MT-02 — contrato de columnas y endurecimiento | `develop` | [#116](https://github.com/dgiron-2025071/AppCarrousel/pull/116) | Mergeado a `main` | 384 DB, 40 importador, 49 pasos + 35 unitarias Deno, front 14+17, verificador 20, CI |

> Nota de proceso: el PR #1 se creó como borrador y GitHub devolvió un error de GraphQL al intentar marcarlo como listo. Se cerró y se recreó como PR #2. El PR #14 no existe.

## Flujo Git

1. Rama de trabajo: `dgiron-2025071`.
2. Commits agrupados por entregable.
3. Push a `origin/dgiron-2025071`.
4. Pull Request hacia `develop`.
5. Merge validado a `develop`.
6. Al cerrar la micro-tarea: Pull Request de `develop` hacia `main`.

No se hace push directo a `main`. Cada merge a `develop` deja la rama de trabajo sincronizada antes del siguiente entregable.

## Entorno local

| Herramienta | Versión / estado |
|---|---|
| Flutter | 3.47.9 (stable) |
| Dart | 3.13.7 |
| Android Studio | Instalado |
| Android SDK | 36 (platform 36 rev.2) |
| Android NDK | 28.2.13676358 |
| Emulador | `Medium_Phone_API_37.0` |
| Node.js | 22.22.3 |
| pnpm | 12.16.1 |
| Supabase CLI | 3.0.0 |
| Docker Desktop | Pendiente (requiere WSL2 y elevación) |

### Abrir el proyecto móvil

Abrir en Android Studio la carpeta `apps/mobile` (no la raíz del repo):

```text
File > Open... > C:\AppCarrousel\apps\mobile
```

### Comandos

```bash
# Validación real de las migraciones (PostgreSQL portátil, sin Docker)
pnpm --dir tools/db-validation test

# Importador de CECOs
pnpm --dir tools/importar-ceco test

# Verificación y pruebas de la Edge Function (Supabase falso, sin credenciales)
npx -y deno check supabase/functions/invitar-usuario/*.ts supabase/functions/tests/*.ts
npx -y deno lint supabase/functions/invitar-usuario/*.ts supabase/functions/tests/*.ts
npx -y deno fmt --check supabase/functions/invitar-usuario/*.ts supabase/functions/tests/*.ts
npx -y deno test -A supabase/functions/tests/*.ts

# Backend con Supabase local (cuando Docker esté disponible)
cp supabase/config.toml.example supabase/config.toml
supabase start
supabase db reset

# Móvil
cd apps/mobile
flutter pub get
flutter analyze
flutter test
flutter build apk --debug
flutter run --dart-define=SUPABASE_URL=... --dart-define=SUPABASE_ANON_KEY=...
```

Los mismos comandos de análisis y pruebas se ejecutan automáticamente en
`.github/workflows/validacion.yml`. Los que usan la CLI de Supabase parten de
`supabase/config.toml.example`: se copia a `supabase/config.toml`, que queda
ignorado por Git junto con `supabase/.env` para no versionar claves locales. La
plantilla fue verificada con la CLI 3.0.0; en este entorno `supabase status` solo
falla por la ausencia de Docker.

## Siguientes pasos

1. Desplegar `invitar-usuario` en el proyecto Supabase real y probar el flujo completo de invitación con correo.
2. Validar las migraciones con `supabase db reset` y JWT reales de Supabase cuando Docker/WSL2 esté disponible, partiendo de `supabase/config.toml.example`.
3. La navegación web de `HomeShell` ya se cubre con `flutter test` inyectando `esWeb: true`: Flutter 3.47.9 no admite `integration_test` en navegador porque el binding no reporta resultados cuando `kIsWeb` es cierto. La cobertura de widgets incluye además `auth`, `dashboard`, `perfil`, `root_gate`, `equipo`, `mi_horario_page`, configuración de empresa y el caso negativo de geocerca congelada. Hoy hay 125 pruebas Flutter; la nueva prueba de `test/core/arquitectura_test.dart` falla si `domain`, `data`, `presentation` o `core` importan dependencias de otra capa.
4. MT-01 cerrada con el merge de `develop` a `main` (PR #39, `894f2b5`).

## Seguridad

- La clave `service_role` nunca se incluye en la app móvil; solo se usa en Edge Functions o administración.
- `user_metadata` no se usa para autorización; el rol y el alcance viven en `app_metadata`.
- Las migraciones se versionan; no se hacen cambios manuales de esquema en el dashboard.
- Las políticas RLS y los grants se revisan antes de cada merge.
- La baja de personal se hace desactivando `public.perfiles.activo`, no borrando la cuenta: las FK con `ON DELETE RESTRICT` impiden perder jornadas, solicitudes y la evidencia de quién revisó.
- Desactivar `public.empresas.activa` corta de inmediato todo el tenant: `current_empresa_id()` devuelve NULL y las políticas fallan cerradas. La Edge Function de invitación usa `service_role` (ignora RLS), así que verifica la empresa activa de forma explícita antes de invitar.
- La Edge Function de invitación compara el `app_metadata` del JWT emitido con el perfil materializado, no con el registro actual de Auth: un token viejo no hereda un cambio de alcance posterior y se rechaza hasta que el administrador vuelva a iniciar sesión.
- Degradar, desactivar o mover de subárbol a un administrador surte efecto de inmediato: `es_admin()` cruza el JWT con el rol, la empresa y el centro del perfil materializado, sin esperar a que expire la sesión.
- La geocerca queda fotografiada al abrir la jornada: mover o redimensionar el parque durante el turno no impide que el empleado cierre donde entró.
- Jornadas y solicitudes referencian al empleado con su `empresa_id`: una fila no puede quedar apuntando a un perfil de otra empresa, y una transferencia entre empresas exige desactivar la cuenta y crear una nueva.
- Una solicitud de horas extras exige la firma del revisor cuando está aprobada o rechazada, y no conserva revisor cuando está pendiente o cancelada. Dos solicitudes vivas del mismo especialista no pueden solaparse; rechazadas y canceladas liberan el rango para corregir y reenviar.
- La revisión solo puede firmarla un perfil `admin` activo de la misma empresa y nunca el propio especialista, incluso si la escritura llega con `service_role`. Desactivar a un administrador impide nuevas firmas pero conserva las que ya emitió. Reasignar la solicitud a otro especialista o empresa vuelve a validar al revisor.
- La app no incluye usuarios, contraseñas ni sesiones de ejemplo.
