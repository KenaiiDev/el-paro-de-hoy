import type { ReactNode } from "react";

/**
 * Text with an offset dot-screen copy behind it, like a slightly misregistered
 * two-color print. The copy covers the same box, so it wraps like the text.
 */
export function Halftone({ children }: { children: ReactNode }) {
  return (
    <span className="relative inline-block">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 translate-x-[0.06em] translate-y-[0.06em] select-none bg-clip-text text-transparent [background-image:radial-gradient(rgb(30_27_24/0.75)_42%,transparent_44%)] [background-size:5px_5px]"
      >
        {children}
      </span>
      <span className="relative">{children}</span>
    </span>
  );
}
