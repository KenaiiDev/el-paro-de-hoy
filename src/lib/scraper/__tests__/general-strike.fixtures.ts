import type { Verdict } from "@/lib/scraper/classifier";

/** Monday 21/12/2026, 10:00 in Buenos Aires: the four-hour CGT strike begins. */
export const CGT_STRIKE_NOW = new Date("2026-12-21T13:00:00Z");

/** Headlines the scraper evaluated on 21/12/2026, taken from the history in Supabase. */
export const CGT_STRIKE_HEADLINES: { title: string; domain: string; publishedAt: string; general: Verdict }[] = [
  // --- They say that the general strike is today ----------------------------
  { title: "A qué hora arranca hoy el paro de la CGT: cómo funcionará el transporte", domain: "minutouno.com", publishedAt: "2026-12-21T11:38:00Z", general: "active" },
  { title: "Paro de la CGT y ATE este lunes 21: cronograma del Subte, bancos, ANSES, PAMI y audiencia por vuelos", domain: "noticiasargentinas.com", publishedAt: "2026-12-20T23:55:17Z", general: "active" },
  { title: "Paro de la CGT y ATE este lunes 21: cómo funcionarán el subte, los bancos, ANSES y PAMI", domain: "c5n.com", publishedAt: "2026-12-21T02:08:00Z", general: "active" },
  { title: "Paro de la CGT y ATE del 21 de diciembre: hasta qué hora atenderán los bancos y qué operaciones se podrán realizar", domain: "perfil.com", publishedAt: "2026-12-21T11:17:37Z", general: "active" },
  { title: "Paro de la CGT del lunes: qué funciona y qué no durante las 4 horas", domain: "elargentino.com.ar", publishedAt: "2026-12-20T20:07:41Z", general: "active" },
  { title: "Comenzó el paro de la CGT y ATE que afecta bancos, oficinas públicas y vuelos", domain: "diputadosbsas.com.ar", publishedAt: "2026-12-21T12:29:00Z", general: "active" },
  { title: "Paro de la CGT y ATE: qué servicios se ven afectados este lunes y en qué horarios", domain: "lanacion.com.ar", publishedAt: "2026-12-21T14:24:00Z", general: "active" },
  { title: "Paro de la CGT y ATE este lunes: cómo funcionan los bancos, colectivos, trenes y vuelos", domain: "infodelestero.com", publishedAt: "2026-12-21T13:57:32Z", general: "active" },
  { title: "Impacto del Paro de CGT y ATE: Todo lo que Debes Saber para Este Lunes", domain: "fmradioelcondor.com.ar", publishedAt: "2026-12-21T01:22:44Z", general: "active" },

  // --- They talk about it without saying when --------------------------------
  { title: "Paro de la CGT: a qué hora comienza y qué servicios se verán afectados", domain: "infobae.com", publishedAt: "2026-12-21T06:19:00Z", general: "possible" },
  { title: "Paro de la CGT y ATE: subte con cortes escalonados y bancos cerrados desde las 13 en la Ciudad y el AMBA", domain: "nueva-ciudad.com.ar", publishedAt: "2026-12-21T14:11:02Z", general: "possible" },
  { title: "Paro de la CGT: el Gobierno porteño exigió garantizar el 50% del transporte y el 75% de la recolección", domain: "inforegion.com.ar", publishedAt: "2026-12-20T18:35:36Z", general: "possible" },
  { title: "La CGT mostró satisfacción por un paro de bajo impacto, expuso sus internas y dejó un mensaje electoral", domain: "infobae.com", publishedAt: "2026-12-21T22:52:06Z", general: "possible" },
  { title: "CGT y ATE convocan a una jornada de paro este lunes: qué pasará con los bancos, el subte y ANSES", domain: "neuquenpost.com", publishedAt: "2026-12-21T11:18:41Z", general: "possible" },

  // --- Not a general strike, or not here --------------------------------------
  { title: "Paro de la CGT y ATE este lunes 21: qué funciona y qué no en San Juan", domain: "diariolaprovinciasj.com", publishedAt: "2026-12-21T10:56:10Z", general: "irrelevant" },
  { title: "Paro del lunes 21: cómo funcionarán el subte, los bancos, ANSES y los vuelos", domain: "elargentino.com.ar", publishedAt: "2026-12-21T00:37:51Z", general: "irrelevant" },
  { title: "Paro nacional para repudiar los tres años de Milei", domain: "diariolonuestro.com.ar", publishedAt: "2026-12-21T10:43:24Z", general: "irrelevant" },
  { title: "Paro de ATE en aeropuertos: cuáles son los 100 vuelos afectados hasta el 31 de diciembre", domain: "radiomitre.cienradios.com", publishedAt: "2026-12-19T13:41:23Z", general: "irrelevant" },
  { title: "Paro de subte hoy: cronograma línea por línea y el detalle del reclamo de los trabajadores", domain: "bigbangnews.com", publishedAt: "2026-12-21T11:37:00Z", general: "irrelevant" },
  { title: "Paro bancario este lunes: qué trámites se podrán realizar y qué servicios estarán afectados", domain: "elonce.com", publishedAt: "2026-12-21T00:12:20Z", general: "irrelevant" },
];
