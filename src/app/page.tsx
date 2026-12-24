import { SectorService } from "@/services/sector.service";
import { GeneralStrikeService } from "@/services/general-strike.service";
import { PushService } from "@/services/push.service";
import { SECTORS } from "@/lib/sectors";
import { summarizeToday } from "@/lib/status-summary";
import { formatBuenosAiresDateline } from "@/lib/time";
import { DynamicFavicon } from "./components/DynamicFavicon";
import { StrikeDashboard } from "./components/StrikeDashboard";

export const revalidate = 60;

function latestUpdate(statuses: { lastUpdate: string }[]): string | undefined {
  return statuses
    .map((s) => s.lastUpdate)
    .sort()
    .at(-1);
}

export default async function HomePage() {
  const [statuses, general] = await Promise.all([SectorService.getFreshStatuses(), GeneralStrikeService.getFresh()]);

  const now = new Date();
  const hasAnyStrike = summarizeToday(SECTORS, statuses, general, now).kind === "strike";
  const lastUpdate = latestUpdate(statuses);

  return (
    <>
      <DynamicFavicon isStrike={hasAnyStrike} />

      <StrikeDashboard
        sectors={SECTORS}
        statuses={statuses}
        general={general}
        now={now}
        lastUpdate={lastUpdate}
        dateline={formatBuenosAiresDateline()}
        pushPublicKey={PushService.publicKey()}
      />

      <footer className="border-t-[3px] border-double border-ink py-4 text-center text-sm">
        <p className="mb-2">
          ¿Te sirvió?{" "}
          <a
            href="https://link.mercadopago.com.ar/hayparo"
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
          >
            Ayudá a mantener el sitio
          </a>
        </p>
        Hecho por{" "}
        <a
          href="https://www.lucasvillanueva.com.ar/"
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2"
        >
          Lucas Villanueva
        </a>
        {" · "}
        <a
          href="https://github.com/KenaiiDev/el-paro-de-hoy"
          target="_blank"
          rel="noopener noreferrer"
          className="underline underline-offset-2"
        >
          GitHub
        </a>
      </footer>
    </>
  );
}
