interface SourceProps {
  headline?: string;
  url?: string;
  className?: string;
}

/** The article a strike was read from. */
export function Source({ headline, url, className = "" }: SourceProps) {
  if (!headline) return null;
  return (
    <p className={className}>
      Fuente:{" "}
      {url ? (
        <a href={url} target="_blank" rel="noopener noreferrer" className="underline underline-offset-2">
          {headline}
        </a>
      ) : (
        <span className="italic">{headline}</span>
      )}
    </p>
  );
}
