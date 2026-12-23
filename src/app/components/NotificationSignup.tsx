"use client";

import { useEffect, useState } from "react";
import type { SectorId } from "@/types/strike";

interface NotificationSignupProps {
  /** VAPID public key of this site. */
  publicKey: string;
  sectors: { id: SectorId; name: string }[];
}

type Support = "checking" | "unsupported" | "needs-install" | "ready";

/** The browser keeps the subscription but not the chosen sectors, so they are remembered here. */
const STORAGE_KEY = "push-sectors";
/** Day and endpoint of the last sync, so that each visit does not cost the server a write. */
const SYNC_KEY = "push-synced";
const API = "/api/push/subscription";

function detectSupport(): Support {
  if ("serviceWorker" in navigator && "PushManager" in window && "Notification" in window) return "ready";
  // iPadOS presents itself as a Mac, but no Mac has a touch screen.
  const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  return isIos ? "needs-install" : "unsupported";
}

async function currentSubscription(): Promise<PushSubscription | null> {
  const registration = await navigator.serviceWorker.getRegistration("/");
  return (await registration?.pushManager.getSubscription()) ?? null;
}

function rememberedSectors(): SectorId[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "[]");
    return Array.isArray(stored) ? stored : [];
  } catch {
    return [];
  }
}

function rememberSectors(sectors: SectorId[]) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sectors));
  } catch {
    // Without storage the choice still reached the server; it just won't be shown next time.
  }
}

const syncMark = ({ endpoint }: PushSubscription) => `${new Date().toDateString()} ${endpoint}`;

function isSynced(subscription: PushSubscription): boolean {
  try {
    return localStorage.getItem(SYNC_KEY) === syncMark(subscription);
  } catch {
    return false;
  }
}

function markSynced(subscription: PushSubscription) {
  try {
    localStorage.setItem(SYNC_KEY, syncMark(subscription));
  } catch {
    // Without storage it just syncs again on the next visit.
  }
}

async function send(method: "PUT" | "DELETE", body: unknown): Promise<void> {
  const response = await fetch(API, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`${method} ${API}: ${response.status}`);
}

/** A subscription made with another key can no longer receive anything from this site. */
function usesKey(subscription: PushSubscription, publicKey: string): boolean {
  const key = subscription.options.applicationServerKey;
  if (!key) return false;
  const encoded = btoa(String.fromCharCode(...new Uint8Array(key)));
  return encoded.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") === publicKey.replace(/=+$/, "");
}

async function subscribe(publicKey: string, sectors: SectorId[]): Promise<void> {
  await navigator.serviceWorker.register("/sw.js");
  const { pushManager } = await navigator.serviceWorker.ready;
  let existing = await pushManager.getSubscription();
  if (existing && !usesKey(existing, publicKey)) {
    await existing.unsubscribe();
    existing = null;
  }
  const subscription =
    existing ?? (await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: publicKey }));
  try {
    await send("PUT", { subscription, sectors });
    markSynced(subscription);
  } catch (error) {
    // Otherwise the browser would look subscribed while the server knows nothing.
    if (!existing) await subscription.unsubscribe();
    throw error;
  }
}

const buttonClass =
  "min-h-11 cursor-pointer border-2 border-ink px-4 py-2 text-base font-bold disabled:cursor-default disabled:opacity-50";

export function NotificationSignup({ publicKey, sectors }: NotificationSignupProps) {
  const [support, setSupport] = useState<Support>("checking");
  const [subscribed, setSubscribed] = useState(false);
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<ReadonlySet<SectorId>>(new Set());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function check() {
      const detected = detectSupport();
      const subscription = detected === "ready" ? await currentSubscription().catch(() => null) : null;
      if (cancelled) return;
      const remembered = rememberedSectors();
      const active = subscription !== null && usesKey(subscription, publicKey) && remembered.length > 0;
      setSupport(detected);
      setSubscribed(active);
      if (!active) return;
      setChosen(new Set(remembered));
      if (isSynced(subscription)) return;
      // The server may have dropped it: saying it again once a day keeps "activados" true.
      try {
        await send("PUT", { subscription, sectors: remembered });
        markSynced(subscription);
      } catch (error) {
        console.error("[push]", error);
      }
    }
    void check();
    return () => {
      cancelled = true;
    };
  }, [publicKey]);

  if (support === "checking" || support === "unsupported") return null;

  const allChosen = chosen.size === sectors.length;

  function toggle(id: SectorId) {
    const next = new Set(chosen);
    if (!next.delete(id)) next.add(id);
    setChosen(next);
    setMessage("");
  }

  async function run(action: () => Promise<string>) {
    setBusy(true);
    setMessage("");
    try {
      setMessage(await action());
    } catch (error) {
      console.error("[push]", error);
      setMessage("No se pudo guardar. Probá de nuevo en un rato.");
    }
    setBusy(false);
  }

  const save = () =>
    run(async () => {
      if ((await Notification.requestPermission()) !== "granted") {
        return "Tu navegador tiene bloqueadas las notificaciones de esta página. Habilitalas en su configuración y probá de nuevo.";
      }
      const selection = sectors.map((s) => s.id).filter((id) => chosen.has(id));
      await subscribe(publicKey, selection);
      rememberSectors(selection);
      setSubscribed(true);
      setOpen(false);
      return "Listo. Te vamos a avisar si hay novedades.";
    });

  const stop = () =>
    run(async () => {
      const subscription = await currentSubscription();
      if (subscription) {
        await subscription.unsubscribe();
        // If this fails, the push service reports the subscription as gone and the server deletes it.
        await send("DELETE", { endpoint: subscription.endpoint }).catch((error) => console.error("[push]", error));
      }
      rememberSectors([]);
      setSubscribed(false);
      setChosen(new Set());
      setOpen(false);
      return "Listo. No vas a recibir más avisos.";
    });

  return (
    <section className="grow border-2 border-ink p-4" aria-labelledby="notifications-title">
      <h2 id="notifications-title" className="border-b border-ink pb-2 text-lg font-bold uppercase tracking-wide">
        Avisos
      </h2>
      <p className="py-3 text-base">
        {subscribed
          ? "Tenés los avisos activados en este dispositivo."
          : "Recibí una notificación cuando haya un paro, se anuncie uno o se levante."}
      </p>

      {!open && (
        <button type="button" className={buttonClass} aria-expanded={false} onClick={() => { setOpen(true); setMessage(""); }}>
          {subscribed ? "Cambiar avisos" : "Avisarme"}
        </button>
      )}

      {open && support === "needs-install" && (
        <div className="text-base">
          <p>En iPhone y iPad primero hay que agregar la página a la pantalla de inicio:</p>
          <ol className="list-decimal space-y-1 py-2 pl-6">
            <li>Tocá el botón Compartir del navegador.</li>
            <li>Elegí «Agregar a inicio».</li>
            <li>Abrí «¿Hay paro?» desde el ícono nuevo y tocá «Avisarme».</li>
          </ol>
        </div>
      )}

      {open && support === "ready" && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <fieldset disabled={busy}>
            <legend className="text-base font-bold">¿De qué sectores?</legend>
            <p className="pb-2 text-sm">Los paros generales se avisan siempre, elijas lo que elijas.</p>
            <label className="flex min-h-11 cursor-pointer items-center gap-3 border-b border-ink/20 text-base italic">
              <input
                type="checkbox"
                className="size-5 accent-ink"
                checked={allChosen}
                onChange={() => {
                  setChosen(new Set(allChosen ? [] : sectors.map((s) => s.id)));
                  setMessage("");
                }}
              />
              Todos
            </label>
            {sectors.map(({ id, name }) => (
              <label key={id} className="flex min-h-11 cursor-pointer items-center gap-3 text-base">
                <input type="checkbox" className="size-5 accent-ink" checked={chosen.has(id)} onChange={() => toggle(id)} />
                {name}
              </label>
            ))}
            <div className="flex flex-wrap gap-3 pt-3">
              <button type="submit" className={`${buttonClass} bg-ink text-paper-ink`} disabled={chosen.size === 0}>
                {busy ? "Guardando…" : subscribed ? "Guardar" : "Activar avisos"}
              </button>
              {subscribed && (
                <button type="button" className={buttonClass} onClick={() => void stop()}>
                  Desactivar
                </button>
              )}
            </div>
          </fieldset>
        </form>
      )}

      <p role="status" className={message ? "pt-3 text-base" : undefined}>
        {message}
      </p>
    </section>
  );
}
