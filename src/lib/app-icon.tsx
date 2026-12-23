import { ImageResponse } from "next/og";

/** Square app icon: a question mark on the strike band color. */
export function appIcon(size: number): ImageResponse {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "#9b3d33",
          color: "#f3f1ea",
          fontSize: size * 0.55,
          fontWeight: 700,
        }}
      >
        ¿?
      </div>
    ),
    { width: size, height: size }
  );
}
