import type { Metadata } from "next";
import { Tinos } from "next/font/google";
import "./globals.css";
import { Analytics } from "@vercel/analytics/next";

/** Metric-compatible stand-in for Times New Roman on systems that lack it. */
const tinos = Tinos({
  variable: "--font-tinos",
  weight: ["400", "700"],
  style: ["normal", "italic"],
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "¿Hay paro hoy o mañana? Buenos Aires y Argentina",
  description:
    "Consultá si hay paro hoy o mañana en transporte, educación, salud, aeronáutico, bancarios, justicia y más en Buenos Aires y Argentina. Se actualiza varias veces por día.",
  keywords: [
    "paro",
    "transporte",
    "AMBA",
    "Buenos Aires",
    "paro hoy",
    "educación",
    "salud",
    "bancarios",
    "aeronautico",
    "justicia",
  ],
  appleWebApp: { capable: true, title: "¿Hay paro?" },
  openGraph: {
    title: "¿Hay paro?",
    description:
      "Paros de hoy y anunciados, por sector, en Buenos Aires y Argentina. Se actualiza varias veces por día.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es">
      <body
        className={`${tinos.variable} antialiased min-h-screen bg-paper text-ink font-serif selection:bg-ink selection:text-paper`}
      >
        {children}
        <Analytics />
      </body>
    </html>
  );
}
