/** A status as a coloured pill that also carries a glyph, so colour is never the only signal. */
const TONES: Record<string, { tone: "ok" | "warn" | "off"; glyph: string }> = {
  active: { tone: "ok", glyph: "●" },
  published: { tone: "ok", glyph: "✓" },
  paid: { tone: "ok", glyph: "✓" },
  pending: { tone: "warn", glyph: "◐" },
  draft: { tone: "warn", glyph: "◐" },
  inactive: { tone: "off", glyph: "○" },
  rejected: { tone: "off", glyph: "×" },
  archived: { tone: "off", glyph: "○" },
};

export function StatusBadge({ status }: { status: string }) {
  const t = TONES[status] ?? { tone: "off" as const, glyph: "○" };
  return (
    <span className={`mla-badge mla-badge-${t.tone}`}>
      <span aria-hidden="true">{t.glyph}</span> {status}
    </span>
  );
}
