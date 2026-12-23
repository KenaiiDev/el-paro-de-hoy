# ¿Hay Paro Hoy?

Una app simple que responde la pregunta más importante de la mañana: **¿hay paro hoy en Argentina?**

Porque nadie quiere enterarse de sorpresas al salir de casa.

**[Ver app en vivo](https://el-paro-de-hoy.vercel.app/)**

## ¿Qué hace?

La app consulta y procesa noticias de Google en tiempo real buscando información sobre paros en **10 sectores clave** (tanto en el AMBA como a nivel Nacional). Presenta la información a través de un diseño de estilo editorial profesional y claro. Si encuentra algo, te muestra:

- **SI** o **NO** hay paro en cada uno de los sectores monitoreados: Colectivos, Trenes, Subtes, Aeronáutico, Educación, Salud, Administración Pública, Bancarios, Recolección y Logística, Justicia.
- **Qué líneas están afectadas** (específico para sectores de transporte como colectivos, trenes y subtes).
- **Qué niveles educativos están afectados** (inicial, primaria, secundaria o universitario), cuando la nota los menciona.
- **Última actualización**, mostrada de forma relativa ("hace x tiempo") para mayor claridad.

La aplicación incluye un contador de "sectores afectados" en la cabecera si hay paros activos, y su favicon es dinámico: 🔴 rojo si hay paro en algún sector, 🟢 verde si todo funciona con normalidad.

## Tecnologías

- **Next.js 16** y **React 19**
- **TypeScript**
- **Tailwind CSS v4**
- **Cheerio** para el scraping del contenido.
- **google-news-url-decoder** para sortear las redirecciones ofuscadas de Google News y obtener las URLs reales.
- **Upstash Redis** para el sistema de caché.

## Cómo funciona

1. Busca en Google News artículos de hoy y de los dos días anteriores (para leer paros anunciados con anticipación) utilizando consultas específicas para cada sector (ej: "paro colectivos hoy amba", "paro bancarios hoy argentina", "paro docentes hoy amba").
2. Filtra los titulares que mencionan una medida de fuerza o una interrupción de servicio.
3. Clasifica cada titular para el sector con un clasificador basado en reglas (`src/lib/scraper/classifier.ts`):
   - Compara palabras completas sin tildes, así "paro" no coincide con "amparo" ni "ate" con "debate".
   - Distingue palabras clave **fuertes** del sector ("colectivos", "UTA") de las **débiles** ("transporte"), y exige que el sector y el paro aparezcan en la misma frase del titular.
   - Detecta si el paro es **hoy**, si está **anunciado** para otro día, si ya **pasó**, si fue **levantado** (o hay conciliación obligatoria) o si el sector **no adhiere**. "Hoy", "mañana" y los días de la semana se interpretan desde la fecha de publicación de cada nota: un "paro mañana" publicado ayer es un paro de hoy.
   - Descarta interrupciones que no son paros (obras, temporal, fallas técnicas), titulares en forma de pregunta y paros de otras provincias en sectores con alcance AMBA.
4. En transporte, entra al artículo original para confirmar el sector cuando el titular es ambiguo y para extraer las líneas afectadas (colectivos, trenes o subtes, según el sector).
5. Antes de marcar un paro, abre el artículo original y lee su fecha de publicación (`article:published_time` o `datePublished`). Google News a veces sirve notas de hace años con fecha nueva: si la nota es anterior al día previo a su fecha en Google News, se descarta como "nota reciclada".
6. Guarda el resultado en Redis con un TTL. La web sólo muestra los estados actualizados hoy.
7. Un paro detectado se mantiene hasta la medianoche de Buenos Aires, aunque la nota deje de aparecer en Google News en las corridas siguientes. Sólo se quita antes si una corrida encuentra que el paro fue levantado. Si una corrida posterior vuelve a detectarlo, suma las líneas o niveles nuevos a los ya detectados. El historial de Supabase guarda lo que detectó cada corrida por separado.
8. Si un titular anuncia un paro del sector para otro día y dice cuál ("paro bancario el viernes"), la tarjeta sigue en "Normal" y muestra "Paro anunciado: viernes 18/12", con enlace a la nota. Si hay varios anuncios, se muestra el más próximo. El anuncio se mantiene aunque la nota salga de Google News, hasta que llega el día del paro o una corrida encuentra que fue levantado. Los anuncios que no dicen el día, o que mencionan el sector de forma ambigua ("transporte"), no se muestran.

## Desarrollo local## Desarrollo local

```bash
# Instalar dependencias usando pnpm (requerido)
pnpm install

# Configurar variables de entorno
# Crear un archivo .env.local con:
# UPSTASH_REDIS_REST_URL=...
# UPSTASH_REDIS_REST_TOKEN=...
# CRON_SECRET=...   # opcional en desarrollo, obligatorio en producción
# SUPABASE_URL=...          # opcional: historial de corridas
# SUPABASE_SECRET_KEY=...   # clave secreta (sb_secret_...) o service_role
# VAPID_PUBLIC_KEY=...      # opcional: notificaciones
# VAPID_PRIVATE_KEY=...
# VAPID_SUBJECT=...         # opcional: URL o mailto: de contacto para los servicios de push

# Iniciar el servidor de desarrollo
pnpm dev
```

Abrí [http://localhost:3000](http://localhost:3000) para ver la aplicación localmente.

### Ejecutar el scraper

La ruta `/api/scraper` requiere el header `Authorization: Bearer <CRON_SECRET>`. En desarrollo, si `CRON_SECRET` no está definido, se permite el acceso sin header.

```bash
curl -H "Authorization: Bearer $CRON_SECRET" "http://localhost:3000/api/scraper?debug=1"
```

Agregar `?debug=1` incluye el detalle de las consultas y artículos analizados.

En producción lo disparan tres schedules de Upstash QStash, en UTC: `*/20 8-12 * * *` (mañana, cada 20 min), `0,30 13-23 * * *` (día, cada 30 min) y `0 0,3,6 * * *` (noche, cada 3 h; no se superpone con los otros dos). Todos usan método `GET`, 1 reintento y el header `Upstash-Forward-Authorization: Bearer <CRON_SECRET>`. Para correrlo a mano está el workflow de GitHub Actions (`.github/workflows/scraper.yml`), que necesita los secrets `SCRAPER_URL` y `CRON_SECRET`. El mismo `CRON_SECRET` debe estar en Vercel, en QStash y en GitHub.

### Notificaciones (Web Push)

Cada persona elige de qué sectores quiere recibir avisos. Al final de cada corrida, el scraper avisa cuando un sector tiene un paro activo, cuando se anuncia uno con fecha y cuando una nota confirma que se levantó un paro ya avisado. Cada paro se avisa una vez por sector y fecha, y lo que encuentra una misma corrida llega en un solo mensaje. Entre las 0 y las 5 (hora de Buenos Aires) no se envía nada: sale con la primera corrida posterior.

Las suscripciones y el registro de lo ya avisado se guardan en Redis (`push:v1:*`). Para activarlas hay que generar un par de claves y definir `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY`; sin ellas el botón no aparece y no se envía nada. Si se cambian las claves, las suscripciones existentes dejan de funcionar.

```bash
pnpm web-push generate-vapid-keys
```

`/api/push/subscription` es público. Para que un abuso no agote los comandos de Redis, en Vercel → Firewall conviene una regla de rate limit por IP sobre esa ruta.

En iPhone y iPad sólo funcionan si la web se agregó a la pantalla de inicio (iOS 16.4 o posterior).

### Historial (Supabase)

Si `SUPABASE_URL` y `SUPABASE_SECRET_KEY` están definidas, cada corrida guarda en Postgres las notas evaluadas con su veredicto y el estado de cada sector (`normal`, `possible`, `announced`, `active`, `lifted`). Sin esas variables el historial se omite. Si Supabase falla, el scraper sigue funcionando y la home se sigue sirviendo desde Redis.

El historial se conserva 90 días: un job diario de `pg_cron` (`prune-scrape-history`) borra las corridas más viejas con sus notas y estados.

El esquema está en `supabase/migrations/`. El CLI de Supabase es una dependencia de desarrollo.

Para probar en local (requiere Docker o Podman; con Podman, antes `systemctl --user start podman.socket`):

```bash
pnpm supabase start   # muestra la Project URL y la clave Secret
pnpm supabase stop    # apaga y conserva los datos
```

En `.env.local`, `SUPABASE_URL` es la URL de la API (`http://127.0.0.1:54321`), no la de Postgres.

Para aplicar el esquema a un proyecto remoto:

```bash
pnpm supabase login
pnpm supabase link --project-ref <ref>
pnpm supabase db push --remote   # sin --remote apunta al stack local
```

### Calidad

```bash
pnpm lint
pnpm typecheck
pnpm test
```

## Notas técnicas

El extractor de líneas reconoce distintos formatos de mención en el texto:

- "Línea 60", "líneas 161, 501 y 228" o listados como "17, 28, 34 (ramal 2) y 44"
- "subte A, C y H" o "todas las líneas de subte"
- "tren Roca" o "línea Sarmiento"

Ignora horarios y fechas ("entre las 10 y 14 horas") y las secciones de notas relacionadas de los portales.

En Educación, el mismo mecanismo detecta los niveles afectados en el titular y el cuerpo de la nota: "nivel inicial" o "jardines", "primaria", "secundaria", y "universidad", "universitario", "CONADU" o "UBA". "Las primarias" (elecciones) y "efectos secundarios" no cuentan. Si la nota no menciona ningún nivel, el paro se muestra sin detalle.

El clasificador se prueba con un conjunto de titulares etiquetados en `src/lib/scraper/__tests__/headlines.fixtures.ts`. Al correr `pnpm test` se informan la precisión y el recall sobre ese conjunto. Para agregar un caso nuevo (por ejemplo, un falso positivo detectado en producción), sumá el titular con el veredicto esperado por sector.

## Autor

Hecho por [Lucas Villanueva](https://www.lucasvillanueva.com.ar/)

[GitHub](https://github.com/KenaiiDev)

## Licencia

MIT
