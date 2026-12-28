/** The Inana mark: an eight-point lime star, with the lowercase wordmark. See DESIGN.md. */
export function InanaMark({ size = 20, className = "" }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} className={className} aria-hidden="true">
      <path fill="var(--brand)" d="M12 .5l2.2 6.2 5.9-2.8-2.8 5.9 6.2 2.2-6.2 2.2 2.8 5.9-5.9-2.8L12 23.5l-2.2-6.2-5.9 2.8 2.8-5.9L.5 12l6.2-2.2L3.9 3.9l5.9 2.8z" />
    </svg>
  );
}

export function InanaLogo({ compact = false, size = 20 }: { compact?: boolean; size?: number }) {
  return (
    <span className="inline-flex items-center gap-2.5" aria-label="Inana">
      <InanaMark size={size} />
      {!compact && (
        <span className="font-display font-semibold tracking-[-0.03em] leading-none" style={{ fontSize: size }}>
          inana
        </span>
      )}
    </span>
  );
}
