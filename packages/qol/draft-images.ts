export type DraftChip = {
  readonly id: string;
  readonly label: string;
  readonly kind?: string;
  readonly type?: string;
  readonly subject?: unknown;
};

export function uploadChips(value: readonly (DraftChip | string)[]): DraftChip[] {
  return value.filter((chip): chip is DraftChip => typeof chip !== "string" && chip.kind === "upload");
}

// Match an entire insertion, including non-images and duplicate names. If the editor
// rejected or changed the batch, don't guess which local file belongs to a badge.
export function matchUploadBatch<T extends { readonly name: string; readonly size: number }>(
  before: readonly DraftChip[],
  after: readonly DraftChip[],
  files: readonly T[],
): readonly (readonly [string, T])[] {
  const existing = new Set(before.map(({ id }) => id));
  const added = after.filter(({ id }) => !existing.has(id));
  const accepted = files.filter(({ size }) => size <= 25 * 1024 * 1024);
  if (added.length !== accepted.length || added.some(({ label }, i) => label !== accepted[i]?.name)) return [];
  return added.map(({ id }, i) => [id, accepted[i]!] as const);
}

// The native File pane's raster formats. Keep SVG (which has a source viewer) out.
export const imageName = (name: string): boolean => /\.(?:png|jpe?g|gif|webp|avif|bmp|ico)$/i.test(name);
