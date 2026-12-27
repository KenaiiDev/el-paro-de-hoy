# ¿Hay paro?

Una app simple que responde la pregunta más importante de la mañana: **¿hay paro hoy en Argentina?**

Porque nadie quiere enterarse de sorpresas al salir de casa.

**[Ver app en vivo](https://hayparo.com.ar/)**

## ¿Qué hace?

La app busca en Google News, varias veces por día, noticias sobre paros en **10 sectores** del AMBA y de alcance nacional: Colectivos, Trenes, Subtes, Aeronáutico, Educación, Salud, Administración Pública, Bancarios, Recolección y Logística, y Justicia. Con eso arma una página con estilo de diario impreso que muestra:

- **La respuesta, arriba de todo:** en una frase, qué sectores están de paro ("Sí, hay paro en Subtes y Bancarios"). Si no encuentra ninguno, dice "No encontramos paros hoy", sin afirmar que todo funcione con normalidad. Si todavía no hay datos del día, también lo dice.
- **Qué está afectado:** las líneas en colectivos, trenes y subtes, o los niveles en educación (inicial, primaria, secundaria o universitario), cuando la nota los menciona.
- **Horarios:** cuándo es el paro ("De 11 a 15, escalonado") y, en subtes, el turno de cada línea. Si las notas no lo dicen o se contradicen, no se muestra. Pasada la hora de fin, si la dan al menos dos medios, dice "Terminó".
- **Paro general:** un aviso propio, arriba de los sectores. No marca a ningún sector en paro: cada uno necesita una nota que lo confirme.
- **Paros programados:** los anunciados para los próximos días, con su fecha y la nota. Si es al día siguiente, dice "mañana". Incluye los de un sector que también para hoy.
- **Estado por sector:** "Paro", "Anunciado", "Sin novedades" (no encontramos un paro en las noticias) o "Sin datos". Los que tienen paro muestran sus horarios, qué está afectado y el enlace a la nota de origen. Primero van los sectores con paro y después los que tienen uno anunciado.
- **Avisos:** notificaciones en el celular o la computadora cuando hay un paro, se anuncia uno o se levanta, de los sectores que cada persona elige. Los paros generales se avisan a todos.
- **Última actualización**, en forma relativa ("hace x tiempo").
- **Fechas especiales:** en las fechas patrias, las fiestas y otros días importantes, una línea con un mensaje y un detalle gráfico debajo del título. La lista está en `src/lib/special-dates.ts`.

El favicon es rojo si hay paro en algún sector y verde si no. Al compartir el enlace, la imagen de vista previa dice si hoy hay paro.

## Tecnologías

- **Next.js 16** y **React 19**
- **TypeScript**
- **Tailwind CSS v4**
- **Cheerio** para el scraping del contenido.
- **google-news-url-decoder** para sortear las redirecciones ofuscadas de Google News y obtener las URLs reales.
- **Upstash Redis** para el estado de cada sector y las suscripciones a los avisos.
- **Upstash QStash** para ejecutar el scraper en horarios fijos.
- **Supabase** (Postgres) para el historial de corridas.
- **web-push** para enviar las notificaciones.

## Cómo funciona

1. Busca en Google News artículos de hoy y de los dos días anteriores (para leer paros anunciados con anticipación) utilizando consultas específicas para cada sector (ej: "paro colectivos hoy amba", "paro bancarios hoy argentina", "paro docentes hoy amba").
2. Filtra los titulares que mencionan una medida de fuerza o una interrupción de servicio.
3. Clasifica cada titular para el sector con un clasificador basado en reglas (`src/lib/scraper/classifier.ts`):
   - Compara palabras completas sin tildes, así "paro" no coincide con "amparo" ni "ate" con "debate".
   - Distingue palabras clave **fuertes** del sector ("colectivos", "UTA") de las **débiles** ("transporte"), y exige que el sector y el paro aparezcan en la misma frase del titular.
   - Detecta si el paro es **hoy**, si está **anunciado** para otro día, si ya **pasó**, si fue **levantado** (o hay conciliación obligatoria) o si el sector **no adhiere**. Si el titular dice que el paro sigue o que se rechazó la conciliación, no cuenta como levantado. "Hoy", "mañana" y los días de la semana se interpretan desde la fecha de publicación de cada nota: un "paro mañana" publicado ayer es un paro de hoy.
   - Descarta interrupciones que no son paros (obras, temporal, fallas técnicas), titulares en forma de pregunta y paros de otras provincias en sectores con alcance AMBA. Que se levante un paro en otra provincia tampoco termina uno del AMBA o nacional.
4. En transporte, entra al artículo original para confirmar el sector cuando el titular es ambiguo y para extraer las líneas afectadas (colectivos, trenes o subtes, según el sector).
5. Antes de dar por cierto que un paro está activo, anunciado o levantado, abre el artículo original y lee su fecha de publicación (`article:published_time` o `datePublished`). Google News a veces sirve notas de hace años con fecha nueva: si la nota es anterior al día previo a su fecha en Google News, se descarta como "nota reciclada". Si la fecha no se puede leer, la nota queda como "posible": no se muestra ni se avisa, salvo que otra nota verificada diga lo mismo.
6. Guarda el resultado en Redis con un TTL. La web sólo muestra los estados actualizados hoy.
7. Un paro detectado se mantiene hasta la medianoche de Buenos Aires, aunque la nota deje de aparecer en Google News en las corridas siguientes. Sólo se quita antes si una corrida encuentra que el paro fue levantado; en ese caso, las notas anteriores a la que lo confirma dejan de contar. Si una corrida posterior vuelve a detectarlo, suma las líneas o niveles nuevos a los ya detectados. El historial de Supabase guarda lo que detectó cada corrida por separado.
8. Si un titular anuncia un paro del sector para otro día y dice cuál ("paro bancario el viernes"), el sector figura como "Anunciado" con la fecha, y el paro aparece en "Paros programados" con enlace a la nota. Si el sector tiene varios anuncios, se muestra el más próximo; si hoy está de paro, se muestra el de hoy. El anuncio se mantiene aunque la nota salga de Google News, hasta que llega el día del paro o una corrida encuentra que fue levantado. Los anuncios que no dicen el día, o que mencionan el sector de forma ambigua ("transporte"), no se muestran.
9. Al final de cada corrida, envía los avisos a quienes se suscribieron a los sectores con novedades (ver [Notificaciones](#notificaciones-web-push)).

## Desarrollo local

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

Cada persona elige de qué sectores quiere recibir avisos. Al final de cada corrida, el scraper avisa cuando un sector tiene un paro activo, cuando se anuncia uno con fecha y cuando una nota confirma que se levantó un paro ya avisado. Los avisos de un paro general llegan a todas las suscripciones, sin importar los sectores elegidos. Cada paro se avisa una vez por sector y fecha, y lo que encuentra una misma corrida llega en un solo mensaje. Entre las 0 y las 5 (hora de Buenos Aires) no se envía nada: sale con la primera corrida posterior.

Las suscripciones y el registro de lo ya avisado se guardan en Redis (`push:v1:*`). Para activarlas hay que generar un par de claves y definir `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY`; sin ellas el botón no aparece y no se envía nada. Si se cambian las claves, las suscripciones existentes dejan de funcionar.

```bash
pnpm web-push generate-vapid-keys
```

`/api/push/subscription` es público: acepta sólo los servicios de push de los navegadores, hasta 30 suscripciones nuevas por hora desde una misma IP y 5000 en total. Para que un abuso no agote los comandos de Redis, en Vercel → Firewall conviene una regla de rate limit por IP sobre esa ruta (por ejemplo, 20 pedidos por minuto).

En iPhone y iPad sólo funcionan si la web se agregó a la pantalla de inicio (iOS 16.4 o posterior).

### Historial (Supabase)

Si `SUPABASE_URL` y `SUPABASE_SECRET_KEY` están definidas, cada corrida guarda en Postgres las notas evaluadas con su veredicto y el estado de cada sector (`normal`, `possible`, `announced`, `active`, `lifted`). El paro general se guarda igual, con el id `general`. Sin esas variables el historial se omite. Si Supabase falla, el scraper sigue funcionando y la home se sigue sirviendo desde Redis.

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

El paro general se detecta aparte de los sectores (`src/lib/scraper/general-strike.ts`): hacen falta notas de dos medios distintos que digan que es hoy, o que nombren el mismo día si es para más adelante, y que al menos una nombre a la CGT. Los titulares del paro de la CGT del 21/12/2026 están en `general-strike.fixtures.ts`.

El clasificador se prueba con un conjunto de titulares etiquetados en `src/lib/scraper/__tests__/headlines.fixtures.ts`. Al correr `pnpm test` se informan la precisión y el recall sobre ese conjunto. Para agregar un caso nuevo (por ejemplo, un falso positivo detectado en producción), sumá el titular con el veredicto esperado por sector.

## Autor

Hecho por [Lucas Villanueva](https://www.lucasvillanueva.com.ar/)

[GitHub](https://github.com/KenaiiDev)

## Licencia

[MIT](LICENSE)
