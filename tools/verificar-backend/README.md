# Verificación del backend desplegado

Comprueba, en segundos y **sin Docker**, que un proyecto Supabase ya tiene el
backend de Carrousel:

- Auth responde.
- Existen las 12 tablas y las 2 vistas de reportes.
- Existen las 4 RPC de negocio con su firma vigente.
- La Edge Function `invitar-usuario` está desplegada.
- La clave pública (`anon`) sigue bloqueada: no puede leer filas ni ejecutar
  las RPC de administración.

Solo hace peticiones de **lectura** o con datos ficticios que deben ser
rechazados. No crea empresas, usuarios ni jornadas.

## Requisitos

- Node.js 22 o superior.
- La **Project URL** y la **anon/publishable key** del proyecto.
- Nunca la clave `service_role`. La herramienta se niega a usarla.

Dónde copiarlas: en el panel de Supabase, **Project Settings → API** (o
**Project Settings → API Keys**).

## Cómo ejecutarla

### PowerShell (Windows)

```powershell
$env:SUPABASE_URL = "https://TU-PROYECTO.supabase.co"
$env:SUPABASE_ANON_KEY = "TU-ANON-KEY"
node tools/verificar-backend/index.mjs
Remove-Item Env:SUPABASE_URL, Env:SUPABASE_ANON_KEY
```

### Bash / macOS / Linux

```bash
SUPABASE_URL="https://TU-PROYECTO.supabase.co" \
SUPABASE_ANON_KEY="TU-ANON-KEY" \
node tools/verificar-backend/index.mjs
```

También puedes pasar los valores como argumentos. Quedan visibles en el
historial de la terminal, así que las variables de entorno son más seguras:

```bash
node tools/verificar-backend/index.mjs \
  --url "https://TU-PROYECTO.supabase.co" \
  --anon-key "TU-ANON-KEY"
```

## Cómo leer la salida

```text
Verificando https://TU-PROYECTO.supabase.co
OK    Auth responde — HTTP 200.
OK    Tabla empresas — existe y anon no ve filas.
...
FALLA Tabla jornadas — no existe o no está expuesta (PGRST205: ...).
Resultado: 20 OK, 1 falla(s).
```

- `OK`: esa pieza está desplegada y protegida.
- `FALLA`: hay que corregirla antes de probar la app.
- Código de salida `0`: todo correcto. `1`: hay fallas. `2`: faltan datos o la
  configuración no es válida.

Para usarlo en un script o en CI:

```bash
node tools/verificar-backend/index.mjs --json
```

## Si algo falla

| Mensaje | Qué hacer |
|---|---|
| `Tabla ... PGRST205` | Aplica las migraciones (`supabase db push` o el SQL Editor) y recarga el esquema en **Project Settings → API → Reload schema**. |
| `RPC ... no existe o cambió su firma` | Verifica que la migración más reciente esté aplicada. No cambies los nombres de los parámetros. |
| `Edge Function ... no está desplegada` | Ejecuta el workflow **Despliegue de Edge Function** o `supabase functions deploy invitar-usuario`. |
| `Edge Function ... devolvió 500` | Faltan secretos de la función. Revisa `APP_REDIRECT_URL` y los secretos del proyecto. |
| `RLS no filtra: anon recibió filas` | **Detente**: una tabla pública está expuesta sin RLS. Revisa las políticas antes de seguir. |
| `anon pudo ejecutar` una RPC | **Detente**: falta `revoke all ... from public` o el `grant execute` es demasiado amplio. |
| `Esa clave es service_role` | Usa la anon/publishable key. La service_role omite RLS y no sirve para esta prueba. |

## Pruebas de la herramienta

No necesitan red ni credenciales:

```bash
node tools/verificar-backend/test/contrato.test.mjs
node tools/verificar-backend/test/verificar.test.mjs
```

La primera compara el catálogo con las migraciones y con el front de pruebas.
La segunda usa un `fetch` falso para comprobar el camino feliz y los fallos
(tabla ausente, RLS rota, RPC abierta, función sin desplegar y error de red).

## Límites

- No valida reglas de negocio ni crea datos de prueba.
- No reemplaza `pnpm --dir tools/db-validation test`, que sí ejecuta las
  migraciones en PostgreSQL real.
- Una tabla vacía también devuelve `[]`; para detectar una RLS mal configurada
  hay que sembrar datos. Esta herramienta detecta el caso más peligroso: que
  `anon` reciba filas existentes.
