import { Composer } from "@earendil-works/elanor-react";
import { checkValue, type FacetSelf, pathParts, withAbortSignal, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { Files } from "@earendil-works/pi-roam/v1/files";
import { useAction, useHeld, useMessages } from "@earendil-works/pi-roam/v1/web";
import { FilePane } from "@earendil-works/pi-roam/v1/web/files";
import { type ComposerButtonProps, composerPart, useSessionSide } from "@earendil-works/pi-roam/v1/web/transcript";
import { type MouseEvent, useEffect, useEffectEvent, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type DraftChip, imageName, matchUploadBatch, uploadChips } from "./draft-images.ts";
import styles from "./image-previews.module.css";
import { messages } from "./messages.ts";
import { qolPlugin } from "./plugin.ts";

type Subject = { readonly machine: MachineId; readonly path: string };
type Image = { readonly id: string; readonly name: string; readonly source: File | Subject };
type Mount = { readonly panel: HTMLElement; readonly header: Element };

function uploadedImage(chip: DraftChip): Subject | undefined {
  if (chip.kind !== "mention" || chip.type !== "pi.files.file" || !imageName(chip.label)) return undefined;
  const subject = chip.subject as Partial<Subject> | undefined;
  if (!subject || typeof subject.path !== "string" || checkValue(MachineId, subject.machine) !== undefined) return undefined;
  const names = pathParts(subject.path)?.names;
  const at = (names?.length ?? 0) - 4;
  // Matches the Files plugin's Upload › name badge, not ordinary @file mentions.
  if (!names || at < 0 || !["Pi", "pi"].includes(names[at]!) || names[at + 1] !== "uploads") return undefined;
  return { machine: subject.machine!, path: subject.path };
}

const draftChips = (value: readonly (DraftChip | string)[]) => value.filter((chip): chip is DraftChip =>
  typeof chip !== "string" && (chip.kind === "upload" || chip.type === "pi.files.file"));
const sameChips = (a: readonly DraftChip[], b: readonly DraftChip[]) =>
  a.length === b.length && a.every((chip, i) => chip === b[i]);

function ImagePreviews({ where }: ComposerButtonProps) {
  const { t } = useMessages(messages);
  const actions = Composer.useActions<DraftChip>();
  const chips = Composer.useValue(draftChips, sameChips);
  const side = useSessionSide();
  const anchor = useRef<HTMLSpanElement>(null);
  const [mount, setMount] = useState<Mount>();
  const [local, setLocal] = useState<ReadonlyMap<string, File>>(() => new Map());
  const [shown, setShown] = useState<string>();
  const images: Image[] = chips.flatMap((chip) => {
    const source = chip.kind === "upload" ? local.get(chip.id) : uploadedImage(chip);
    return source ? [{ id: chip.id, name: chip.label, source }] : [];
  });

  useEffect(() => {
    // The below slot gives us the actual composer model, but there is no above-input
    // slot. Place the strip in the native header without moving or replacing the editor.
    const panel = anchor.current?.closest("[data-composer-below]")?.previousElementSibling;
    if (!(panel instanceof HTMLElement) || !panel.matches("[data-composer]")) return;
    const header = panel.querySelector(":scope > [data-composer-field]")?.previousElementSibling;
    if (header && header === panel.firstElementChild) setMount({ panel, header });
  }, []);

  useEffect(() => {
    if (!mount) return;
    const { panel } = mount;
    const timers = new Set<number>();
    const capture = (event: Event) => {
      const list = event instanceof ClipboardEvent ? event.clipboardData?.files
        : event instanceof DragEvent ? event.dataTransfer?.files
        : event.target instanceof HTMLInputElement && event.target.type === "file" ? event.target.files : undefined;
      if (!list?.length) return;
      const files = Array.from(list);
      if (!files.some((file) => imageName(file.name))) return;
      const before = uploadChips(actions.getValue());
      // The editor owns the event. Read its new value after its attach handler
      // has consumed the files and assigned chip IDs, not during capture.
      const timer = window.setTimeout(() => {
        timers.delete(timer);
        const matches = matchUploadBatch(before, uploadChips(actions.getValue()), files)
          .filter(([, file]) => imageName(file.name));
        if (matches.length) setLocal((old) => new Map([...old, ...matches]));
      }, 0);
      timers.add(timer);
    };
    for (const name of ["paste", "change", "drop"]) panel.addEventListener(name, capture, true);
    return () => {
      for (const name of ["paste", "change", "drop"]) panel.removeEventListener(name, capture, true);
      for (const timer of timers) window.clearTimeout(timer);
    };
  }, [actions, mount]);

  useEffect(() => {
    const pending = new Set(uploadChips(chips).map(({ id }) => id));
    setLocal((old) => {
      const kept = [...old].filter(([id]) => pending.has(id));
      return kept.length === old.size ? old : new Map(kept);
    });
    if (shown !== undefined && !chips.some(({ id }) => id === shown)) setShown(undefined);
  }, [chips, shown]);

  function open(image: Image) {
    if (!(image.source instanceof File) && side) {
      setShown(undefined);
      side.open(FilePane, image.source, { pending: true });
    } else {
      setShown(image.id);
    }
  }

  const openBadge = useEffectEvent((event: globalThis.MouseEvent) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const chip = event.target instanceof Element && event.target.closest("[data-message] [data-chip-id]");
    if (!chip) return;
    const image = images.find(({ id }) => id === chip.getAttribute("data-chip-id"));
    if (image) open(image);
  });
  useEffect(() => {
    if (!mount) return;
    const click = (event: globalThis.MouseEvent) => openBadge(event);
    mount.panel.addEventListener("click", click);
    return () => mount.panel.removeEventListener("click", click);
  }, [mount]);

  return <>
    <span hidden ref={anchor} data-qol-image-anchor="" />
    {mount && images.length > 0 && createPortal(
      <div aria-label={t("draftImages")} className={styles.strip} role="group" data-qol-draft-images="">
        {images.map((image) => {
          const props = { image, open: () => open(image), shown: shown === image.id, close: () => setShown(undefined) };
          return image.source instanceof File
            ? <ImageTile {...props} blob={image.source} key={image.id} />
            : <UploadedTile {...props} subject={image.source} workspace={where.workspace} key={image.id} />;
        })}
      </div>, mount.header,
    )}
  </>;
}

type TileProps = { readonly image: Image; readonly open: () => void; readonly shown: boolean; readonly close: () => void };

function UploadedTile({ subject: { machine, path }, workspace, ...props }: TileProps & {
  readonly subject: Subject; readonly workspace: WorkspaceId;
}) {
  const hold = useHeld(Files, { workspace, machine }, [] as const);
  const files = hold.kind === "ready" ? hold.held.plain : undefined;
  const { overlap } = useAction();
  const run = useEffectEvent(overlap);
  const [loaded, setLoaded] = useState<{ path: string; machine: MachineId; workspace: WorkspaceId; blob: Blob | null }>();
  useEffect(() => {
    if (!files) return;
    const controller = new AbortController();
    void run(async (context) => {
      const { url } = await files.download({ path, lasts: "once" }, withAbortSignal(controller.signal, context));
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) return null;
      const blob = await response.blob();
      return blob.size <= 25 * 1024 * 1024 ? blob : null;
    }).then((result) => {
      if (!controller.signal.aborted) setLoaded({ path, machine, workspace, blob: result.kind === "done" ? result.value : null });
    });
    return () => controller.abort();
  }, [files, path, machine, workspace]);
  const blob = hold.kind === "loading" ? undefined : !files ? null
    : loaded?.path === path && loaded.machine === machine && loaded.workspace === workspace ? loaded.blob : undefined;
  return <ImageTile {...props} blob={blob} />;
}

function ImageTile({ image, open, shown, close, blob }: TileProps & { readonly blob: Blob | null | undefined }) {
  const { t } = useMessages(messages);
  const [url, setUrl] = useState<{ blob: Blob; src: string }>();
  const [broken, setBroken] = useState<string>();
  useEffect(() => {
    if (!blob) return;
    const src = URL.createObjectURL(blob);
    setUrl({ blob, src });
    return () => URL.revokeObjectURL(src);
  }, [blob]);
  const src = url && url.blob === blob && broken !== url.src ? url.src : undefined;
  const label = t("previewImage", image.name);
  const status = blob === undefined ? t("loadingImage") : t("imageUnavailable");
  return <>
    <button type="button" aria-label={label} className={styles.tile} onClick={open} title={image.name}>
      {src ? <img alt="" src={src} onError={() => setBroken(src)} /> : <span>{status}</span>}
    </button>
    {shown && <LargeImage close={close} name={image.name} src={src} status={status} />}
  </>;
}

function LargeImage({ close, name, src, status }: {
  readonly close: () => void; readonly name: string; readonly src: string | undefined; readonly status: string;
}) {
  const { t } = useMessages(messages);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);
  // A modal portal's events otherwise bubble through the composer slot in React.
  const stop = (event: MouseEvent) => event.stopPropagation();
  return createPortal(
    <dialog aria-label={name} className={styles.dialog} onMouseDown={stop} onCancel={(event) => { event.preventDefault(); close(); }} ref={ref}>
      <button type="button" onClick={close}>{t("closeImage")}</button>
      {src ? <img alt={name} src={src} /> : <p role="status">{status}</p>}
    </dialog>, document.body,
  );
}

export function addImagePreviews(self: FacetSelf): void {
  composerPart(self, { slot: "below", part: qolPlugin.id("image-previews"), component: ImagePreviews });
}
