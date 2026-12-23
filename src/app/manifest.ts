import type { MetadataRoute } from "next";

/** iPhone only allows notifications for sites installed on the home screen. */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "¿Hay paro?",
    short_name: "¿Hay paro?",
    description: "Paros de hoy y anunciados, por sector, en Buenos Aires y Argentina.",
    lang: "es-AR",
    id: "/",
    start_url: "/",
    display: "standalone",
    background_color: "#e8e6de",
    theme_color: "#e8e6de",
    icons: [192, 512].map((size) => ({
      src: `/app-icon/${size}`,
      sizes: `${size}x${size}`,
      type: "image/png",
    })),
  };
}
