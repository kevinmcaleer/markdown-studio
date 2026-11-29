import { StateEffect, StateField, Transaction, type EditorState, type Extension } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";
import { imageAt, imageMarkdown } from "./imagePopover";
import { isLayersUrl, LAYERS_MODEL_EVENT, LAYERS_UPDATE_EVENT, layersOpener, layersUrl, type LayersHistoryEntry, type LayersOpenHow, type LayersUpdateProgress } from "./layersFacet";
import { hiddenComments } from "./hiddenComments";
import { historyTheme } from "./layersHistory";
import type { SlashCommand } from "./slashMenu";

// Layers graphics in the text (the `layers` option). A graphic is an ordinary
// picture line, `![Title](url#layers)`: the PNG carries its own layers, and
// the #layers mark says so. It's drawn and edited like any picture (size,
// caption, gallery). "/Graphic" starts one where the cursor is, and "Edit
// graphic" on the picture opens it again, in the page in place of the
// picture or full screen; the editor's own button switches between the two.
// Done uploads the new PNG through the host's uploadImage and points the
// picture at it.
//
// Layers itself (Fabric.js) isn't bundled: the host's `load()` supplies it,
// the first time a graphic is opened.

/** What Layers' module gives the editor (see packages/layers). */
export type LayersApi = {
  mount(el: HTMLElement, options: Record<string, unknown>): LayersEditor;
  readDoc(url: string, fetchImage?: (url: string) => Promise<Blob>): Promise<unknown | null>;
  /** The next assembly step after a graphic (Layers 3D scenes). */
  nextStepDoc?(doc: unknown): unknown;
  /** A copy of a step to go straight after it, its step number one on (Layers 3D scenes). */
  duplicateStepDoc?(doc: unknown): unknown;
  staleScenes?(doc: unknown, stamp: number): number;
  hasScene?(doc: unknown): boolean;
  /** Whether a graphic has a screw inventory, which follows the project's model as 3D scenes do. */
  hasInventory?(doc: unknown): boolean;
  stepBadge?(doc: unknown): { last: number; auto: number | null } | null;
};

/** The project's 3D model, as Layers keeps it: `stamp` goes up with each change. */
export type LayersProjectModel = { version: 1; stamp: number; parts: unknown[]; views?: unknown[]; defaultView?: string; steps?: unknown[]; guide?: unknown };
/** The 2D wiring diagram as 3D scenes use it (Layers' WiringHost). */
export type LayersWiringHost = {
  load: () => Promise<unknown | null>;
  addConnections?: (connections: unknown[]) => Promise<unknown[]>;
  open?: (connection?: string) => void;
  saveSockets?: (slug: string, sockets: unknown) => Promise<void>;
};
export type LayersEditor = {
  setMode(mode: "inline" | "full"): void;
  mode(): "inline" | "full";
  destroy(): void;
  focus(): void;
  /** Resolves once it has opened (layers loaded, 3D pictures drawn again with `updateScenes`). */
  ready?(): Promise<void>;
  getDoc?(): unknown;
  exportResult?(): Promise<LayersResult>;
  /** Draws an assembly guide from the project's model, a page at a time (Layers 3D scenes). */
  assemblyGuide?(guide: { title?: string; each(result: LayersResult, index: number, total: number): void | Promise<void> }): Promise<number>;
  /** Draws the screw inventory from the project's model: false when it has no screws (Layers 3D scenes). */
  screwInventory?(): Promise<boolean>;
  /** The project's wire list as a Markdown table, "" with no wires (Layers 3D scenes). */
  wireList?(): Promise<string>;
  /** The project's model as a looping MP4 (or GIF where the browser can't make one): assembled, apart, once round, together again (Layers 3D scenes). */
  /** Opens the project's model on its own, full screen: true when Done saved it (Layers 3D scenes). */
  editModel?(): Promise<boolean>;
  /** A still picture of the project's model with its counts, null with no model (Layers 3D scenes). */
  modelPicture?(options?: { width?: number; height?: number }): Promise<ModelPicture | null>;
  animatedModel?(options?: { width?: number; height?: number; progress?(done: number, total: number): void; format?: "auto" | "gif"; style?: AnimationStyle }): Promise<{ blob: Blob; type: "video/mp4" | "image/gif"; width: number; height: number; stamp: number }>;
};
export type LayersResult = { png: Blob; title: string; width: number; height: number };
/** A picture of the project's model (a PNG at twice its size) and what's in it. */
export type ModelPicture = { blob: Blob; width: number; height: number; stamp: number; parts: number; joints: number; wires: number; screws: number; steps: number };

export type LayersOptions = {
  /** Loads Layers: `() => import("…/layers.js")`. */
  load: () => Promise<LayersApi>;
  /** Fetches a picture's bytes (to read a graphic's layers or draw on a photo). Defaults to fetch with credentials. */
  fetchImage?: (url: string) => Promise<Blob>;
  /** The host's 3D models (STL files), offered in a graphic's 3D scenes. */
  listModels?: () => Promise<{ url: string; title?: string; thumbnail?: string | (() => Promise<Blob | string | null | undefined>) }[]>;
  /** Fetches a model's bytes for a 3D scene. Defaults to fetch with credentials. */
  fetchModel?: (url: string) => Promise<ArrayBuffer | Blob>;
  /**
   * The project's 3D model (null: none yet), which every 3D scene picks its
   * parts from. With both, graphics drawn from an older version say so and
   * offer to update, and graphics with a scene offer "Next step".
   */
  loadModel?: () => Promise<LayersProjectModel | null>;
  saveModel?: (model: LayersProjectModel) => Promise<void>;
  /**
   * The project's 2D wiring diagram, for 3D scenes' wires: { load(),
   * addConnections?(list), open?(connectionId), saveSockets?(slug, sockets) }
   * (see Layers' scene/wiring2d.ts). With it, a 3D wire takes its colours
   * from the diagram's connection, and "Add missing wires" routes the
   * diagram's cables between sockets.
   */
  wiring?: LayersWiringHost;
  /** Where "/Graphic" opens a new one: in the page (the default) or full screen. */
  mode?: "inline" | "full";
  /** After a graphic is saved: its old picture's link (to tidy up, say) and the new one. */
  onReplace?: (oldUrl: string, newUrl: string) => void;
  /**
   * A graphic's earlier versions the host keeps (published ones, say),
   * newest first. With any, the graphic shows a History button that lists them.
   */
  history?: (url: string) => Promise<LayersHistoryEntry[]>;
};

export type LayersHost = LayersOptions & {
  /** `replaces`: the graphic's old picture, when this is a new render of it (so the host can keep only the ones it needs). */
  uploadImage: (file: File, options?: { replaces?: string }) => Promise<string>;
  listImages?: () => Promise<{ url: string; title?: string }[]>;
};

/** A short file name for a graphic titled `title`. */
export function graphicFileName(title: string): string {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return `${slug || "graphic"}.layers.png`;
}

/** Where a new graphic's picture line goes, for the editor opened at `pos`: on its own line, as its own paragraph. */
export function newGraphicInsert(doc: string, pos: number, markdown: string): { from: number; to: number; insert: string } {
  const lineStart = doc.lastIndexOf("\n", pos - 1) + 1;
  let lineEnd = doc.indexOf("\n", pos);
  if (lineEnd < 0) lineEnd = doc.length;
  const text = doc.slice(lineStart, lineEnd);
  const next = lineEnd < doc.length ? doc.slice(lineEnd + 1, (doc.indexOf("\n", lineEnd + 1) + 1 || doc.length + 1) - 1) : "";
  // A line after it, so the cursor can rest below the picture (and a paragraph after stays its own).
  const after = next.trim() || lineEnd >= doc.length ? "\n" : "";
  if (!text.trim()) return { from: lineStart, to: lineEnd, insert: markdown + after };
  return { from: lineEnd, to: lineEnd, insert: `\n\n${markdown}${after}` };
}

// ------------------------------------------------------------ the open graphic

type Open = { id: number; pos: number; isNew: boolean };
const openEffect = StateEffect.define<Open>();
const closeEffect = StateEffect.define<number>();

type Session = {
  id: number;
  container: HTMLElement;
  editor: LayersEditor | null;
  closed: boolean;
};
const sessions = new WeakMap<EditorView, Session>();
let nextId = 1;

class LayersWidget extends WidgetType {
  constructor(readonly id: number) {
    super();
  }
  eq(other: LayersWidget) {
    return other.id === this.id;
  }
  toDOM(view: EditorView) {
    const s = sessions.get(view);
    if (s && s.id === this.id) return s.container;
    return document.createElement("div");
  }
  get estimatedHeight() {
    return 520;
  }
  ignoreEvent() {
    return true;
  }
  destroy() {
    // The session outlives a redraw; closing it is what ends it.
  }
}

const field = StateField.define<Open | null>({
  create: () => null,
  update(value, tr) {
    for (const e of tr.effects) {
      if (e.is(openEffect)) return e.value;
      if (e.is(closeEffect) && value?.id === e.value) return null;
    }
    if (!value || !tr.docChanged) return value;
    const pos = tr.changes.mapPos(value.pos, value.isNew ? 1 : -1);
    return pos === value.pos ? value : { ...value, pos };
  },
});

function decorationsFor(state: EditorState, open: Open): DecorationSet {
  const widget = new LayersWidget(open.id);
  const line = state.doc.lineAt(Math.min(open.pos, state.doc.length));
  // On a picture: in its place. A new graphic: after the cursor's line.
  if (!open.isNew && imageAt(state, open.pos)) return Decoration.set([Decoration.replace({ widget, block: true }).range(line.from, line.to)]);
  return Decoration.set([Decoration.widget({ widget, block: true, side: 1 }).range(line.to)]);
}

// Block decorations have to come straight from the state, not a view plugin.
const decorations = EditorView.decorations.compute([field, "doc"], (state) => {
  const open = state.field(field);
  return open ? decorationsFor(state, open) : Decoration.none;
});

const loaded = new WeakMap<LayersOptions["load"], Promise<LayersApi>>();
function loadLayers(load: LayersOptions["load"]): Promise<LayersApi> {
  let p = loaded.get(load);
  if (!p) {
    p = load().catch((e) => {
      loaded.delete(load);
      throw e;
    });
    loaded.set(load, p);
  }
  return p;
}

const defaultFetch = async (url: string) => {
  const resp = await fetch(url, { credentials: "include" });
  if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
  return resp.blob();
};

function closeSession(view: EditorView, extra: Parameters<EditorView["dispatch"]>[0] = {}): void {
  const s = sessions.get(view);
  if (!s) return;
  s.closed = true;
  sessions.delete(view);
  view.dispatch({ ...extra, effects: closeEffect.of(s.id) });
  s.editor?.destroy();
  s.container.remove();
}

/**
 * Opens Layers in the text: on the picture whose Markdown starts at `pos`
 * (its graphic, or a new graphic drawn over the photo), or, with `pos` on a
 * line that isn't a picture, a new graphic there.
 */
// The project's model, asked for at most every few seconds, and each
// graphic's layers by its link (a saved graphic gets a new link).
const modelCache = new WeakMap<LayersHost, { at: number; model: Promise<LayersProjectModel | null> }>();
function projectModel(host: LayersHost): Promise<LayersProjectModel | null> {
  const got = modelCache.get(host);
  if (got && Date.now() - got.at < 5000) return got.model;
  const model = host.loadModel ? host.loadModel().catch(() => null) : Promise.resolve(null);
  modelCache.set(host, { at: Date.now(), model });
  return model;
}
const docCache = new Map<string, Promise<unknown | null>>();
function graphicDoc(api: LayersApi, url: string, fetchImage: (url: string) => Promise<Blob>): Promise<unknown | null> {
  let doc = docCache.get(url);
  if (!doc) {
    doc = api.readDoc(url, fetchImage).catch(() => null);
    docCache.set(url, doc);
    if (docCache.size > 200) docCache.delete(docCache.keys().next().value!);
  }
  return doc;
}

/** Whether the graphic at `url` has 3D scenes, and how many are behind the project's model. */
/** The Layers graphics in the text, in order: each one's link and where its Markdown starts. */
export function graphicsIn(text: string): { url: string; at: number }[] {
  const out: { url: string; at: number }[] = [];
  for (const m of text.matchAll(/!\[[^\]\n]*\]\(\s*<?([^)\s>]+)/g)) if (isLayersUrl(m[1])) out.push({ url: m[1], at: m.index! });
  return out;
}

/**
 * The step number for a graphic starting at `pos`: the graphics before it,
 * top to bottom, each count on from the last (one that follows its place
 * takes the step before plus one; one numbered by hand keeps its number).
 */
async function stepAt(api: LayersApi, host: LayersHost, text: string, pos: number): Promise<number> {
  let prev = 0;
  if (!api.stepBadge) return 1;
  for (const g of graphicsIn(text)) {
    if (g.at >= pos) break;
    const step = api.stepBadge(await graphicDoc(api, g.url, host.fetchImage ?? defaultFetch));
    if (step) prev = step.auto !== null ? prev + 1 : step.last;
  }
  return prev + 1;
}

/** What a graphic's mark says: its 3D scenes behind the project's model, or its step number out of place. */
async function graphicStatus(host: LayersHost, url: string, text = ""): Promise<{ scene: boolean; stale: number; step?: number } | null> {
  if (!isLayersUrl(url)) return null;
  const api = await loadLayers(host.load);
  const doc = await graphicDoc(api, url, host.fetchImage ?? defaultFetch);
  if (!doc) return null;
  const scene = !!api.hasScene?.(doc);
  const follows = scene || !!api.hasInventory?.(doc);
  const model = follows && host.loadModel && host.saveModel ? await projectModel(host) : null;
  const stale = model && api.staleScenes ? api.staleScenes(doc, model.stamp) : 0;
  const badge = api.stepBadge?.(doc);
  const at = graphicsIn(text).find(g => g.url === url);
  let step: number | undefined;
  if (badge && badge.auto !== null && at) {
    const want = await stepAt(api, host, text, at.at);
    if (want !== badge.auto) step = want;
  }
  return { scene: scene && !!(host.loadModel && host.saveModel), stale, ...(step ? { step } : {}) };
}

// ------------------------------------------------------------ updating in one press

/** Where the graphic at `url` is in the text now, if it's still there. */
function graphicAt(view: EditorView, url: string) {
  const g = graphicsIn(view.state.doc.toString()).find(g => g.url === url);
  return g ? imageAt(view.state, g.at) : null;
}

const updating = new WeakMap<EditorView, Map<string, Promise<void>>>();

/**
 * "Update" on an out-of-date graphic: opens it out of sight with its 3D
 * pictures drawn again from the project's model and its step number put
 * right, saves the new picture and points the text at it, as Save would.
 */
export function updateGraphic(view: EditorView, host: LayersHost, url: string, stepOnly = false): Promise<void> {
  let runs = updating.get(view);
  if (!runs) updating.set(view, (runs = new Map()));
  const running = runs.get(url);
  if (running) return running;
  const run = redraw(view, host, url, stepOnly).finally(() => runs!.delete(url));
  runs.set(url, run);
  return run;
}

async function redraw(view: EditorView, host: LayersHost, url: string, stepOnly = false): Promise<void> {
  if (view.state.readOnly) return;
  const api = await loadLayers(host.load);
  const fetchImage = host.fetchImage ?? defaultFetch;
  const doc = await api.readDoc(url, fetchImage);
  if (!doc) throw new Error("its layers couldn't be read");
  const text = view.state.doc.toString();
  const st = await graphicStatus(host, url, text);
  // Step only: its number put right; a 3D picture behind the model stays marked so.
  const redrawScenes = !!st?.stale && !stepOnly;
  const g = graphicsIn(text).find(g => g.url === url);
  const stepNumber = g ? await stepAt(api, host, text, g.at).catch(() => undefined) : undefined;
  const box = document.createElement("div");
  box.className = "cm-layers-hidden";
  box.style.cssText = "position:fixed;left:-40000px;top:0;width:1200px;height:800px;overflow:hidden;pointer-events:none";
  document.body.appendChild(box);
  let editor: LayersEditor | null = null;
  try {
    editor = api.mount(box, {
      doc,
      mode: "inline",
      allowInline: true,
      fetchImage,
      listImages: host.listImages,
      listModels: host.listModels,
      wiring: host.wiring,
      fetchModel: host.fetchModel ?? (async (u: string) => (await defaultFetch(u)).arrayBuffer()),
      ...(host.loadModel && host.saveModel ? { loadModel: () => projectModel(host), saveModel: host.saveModel } : {}),
      updateScenes: redrawScenes,
      stepNumber,
      onDone: () => {},
      onCancel: () => {},
    });
    if (!editor.ready || !editor.exportResult) throw new Error("this version of Layers can't update a graphic without opening it");
    await editor.ready();
    // A picture that couldn't be drawn again stays out of date, rather than saved as if it were done.
    const model = redrawScenes ? await projectModel(host) : null;
    if (model && api.staleScenes && editor.getDoc && api.staleScenes(editor.getDoc(), model.stamp)) {
      throw new Error("its 3D picture couldn't be drawn again; open it with Edit graphic to see why");
    }
    const result = await editor.exportResult();
    const file = new File([result.png], graphicFileName(result.title), { type: "image/png" });
    const newUrl = layersUrl(await host.uploadImage(file, { replaces: url }));
    const current = graphicAt(view, url);
    if (!current) return;
    const insert = imageMarkdown({ alt: result.title || current.alt || "Graphic", url: newUrl, title: current.title });
    view.dispatch({ changes: { from: current.from, to: current.to, insert }, userEvent: "input.layers" });
    if (newUrl !== url) host.onReplace?.(url, newUrl);
  } finally {
    editor?.destroy();
    box.remove();
  }
}

/** The graphics in `text` that are out of date (behind the model, or numbered out of place). */
async function pendingGraphics(host: LayersHost, text: string): Promise<string[]> {
  const out: string[] = [];
  for (const { url } of graphicsIn(text)) {
    if (out.includes(url)) continue;
    const st = await graphicStatus(host, url, text).catch(() => null);
    if (st && (st.stale || st.step)) out.push(url);
  }
  return out;
}

/**
 * After a step is put in between (Next step, Duplicate step), the graphics
 * below the one at `url` that number themselves from their place get their
 * new numbers, top to bottom, one at a time. Only their numbers change.
 */
export async function renumberAfter(view: EditorView, host: LayersHost, url: string): Promise<number> {
  let done = 0;
  const failed: string[] = [];
  for (;;) {
    const text = view.state.doc.toString();
    const list = graphicsIn(text);
    const i = list.findIndex(g => g.url === url);
    if (i < 0) break;
    let next: string | null = null;
    for (const g of list.slice(i + 1)) {
      if (failed.includes(g.url)) continue;
      const st = await graphicStatus(host, g.url, text).catch(() => null);
      if (st?.step) {
        next = g.url;
        break;
      }
    }
    if (!next || view.state.readOnly) break;
    try {
      await updateGraphic(view, host, next, true);
      // Still there under its old link: it wasn't saved, so it isn't tried again.
      if (graphicsIn(view.state.doc.toString()).some(g => g.url === next)) failed.push(next);
      else done++;
    } catch {
      failed.push(next);
    }
  }
  return done;
}

const allRuns = new WeakMap<EditorView, LayersUpdateProgress>();
function sayProgress(view: EditorView, p: LayersUpdateProgress): void {
  if (p) allRuns.set(view, p);
  else allRuns.delete(view);
  dispatchEvent(new CustomEvent(LAYERS_UPDATE_EVENT, { detail: p }));
}

/**
 * "Update all": every out-of-date graphic, top to bottom, one at a time.
 * Each is checked again as its turn comes (an earlier one's new step
 * number can put a later one right). Says how many it saved.
 */
export async function updateAllGraphics(view: EditorView, host: LayersHost): Promise<number> {
  if (allRuns.get(view) || view.state.readOnly) return 0;
  const first = await pendingGraphics(host, view.state.doc.toString());
  let done = 0;
  const failed: string[] = [];
  sayProgress(view, { done, total: first.length });
  try {
    for (;;) {
      const text = view.state.doc.toString();
      const todo = (await pendingGraphics(host, text)).filter(u => !failed.includes(u));
      if (!todo.length) break;
      sayProgress(view, { done, total: done + todo.length });
      try {
        await updateGraphic(view, host, todo[0]);
        done++;
      } catch {
        failed.push(todo[0]);
      }
    }
  } finally {
    sayProgress(view, null);
  }
  if (failed.length) throw new Error(`${failed.length === 1 ? "One graphic" : `${failed.length} graphics`} couldn't be updated; open ${failed.length === 1 ? "it" : "them"} with Edit graphic to see why.`);
  return done;
}

export function openLayers(view: EditorView, host: LayersHost, pos: number, mode: "inline" | "full" = "inline", how: LayersOpenHow = {}): void {
  if (view.state.readOnly) return;
  if (sessions.has(view)) closeSession(view);
  const at = imageAt(view.state, pos);
  // "Next step" and "Duplicate step" start a new graphic after this one, from a copy of it.
  const after = !!(how.nextStep || how.duplicate);
  const image = after ? null : at;
  const from = after ? at : image;
  const id = nextId++;
  const container = document.createElement("div");
  container.className = "cm-layers-block";
  container.innerHTML = '<div class="cm-layers-loading">Opening Layers…</div>';
  const session: Session = { id, container, editor: null, closed: false };
  sessions.set(view, session);
  view.dispatch({ effects: openEffect.of({ id, pos, isNew: !image }), scrollIntoView: false });

  const fetchImage = host.fetchImage ?? defaultFetch;
  const oldUrl = image?.url ?? "";
  void (async () => {
    try {
      const api = await loadLayers(host.load);
      let doc = from && isLayersUrl(from.url) ? await api.readDoc(from.url, fetchImage) : null;
      if (how.nextStep && doc && api.nextStepDoc) doc = api.nextStepDoc(doc);
      else if (how.duplicate && doc) {
        if (!api.duplicateStepDoc) throw new Error("this version of Layers can't duplicate a step");
        doc = api.duplicateStepDoc(doc);
      }
      // Its step number from its place: after the graphic it's the next step of, or where it is.
      const text = view.state.doc.toString();
      const stepNumber = await stepAt(api, host, text, after && from ? from.to : image ? image.from : pos).catch(() => undefined);
      // The model saved (its parts, steps or the guide's tools changed): the assembly guide follows once this graphic is done.
      let modelSaved = false;
      const followGuide = () => {
        if (!modelSaved) return;
        void refreshAssemblyGuide(view, host).catch(() => {});
        void refreshAnimatedModels(view, host).catch(() => {});
      };
      if (session.closed) return;
      container.innerHTML = "";
      session.editor = api.mount(container, {
        doc,
        picture: image && !doc ? image.url : null,
        title: image?.alt && !/\.(png|jpe?g|gif|webp|svg)$/i.test(image.alt) ? image.alt : "",
        mode,
        fetchImage,
        listImages: host.listImages,
        listModels: host.listModels,
        wiring: host.wiring,
        fetchModel: host.fetchModel ?? (async (url: string) => (await defaultFetch(url)).arrayBuffer()),
        ...(host.loadModel && host.saveModel
          ? {
              loadModel: () => projectModel(host),
              saveModel: async (model: LayersProjectModel) => {
                await host.saveModel!(model);
                modelCache.set(host, { at: Date.now(), model: Promise.resolve(model) });
                modelSaved = true;
                // Other graphics on the page check whether they're now behind.
                dispatchEvent(new CustomEvent(LAYERS_MODEL_EVENT));
              },
            }
          : {}),
        updateScenes: !!(how.update || how.nextStep),
        stepNumber,
        doneLabel: "Save",
        onDone: async (result: LayersResult) => {
          const file = new File([result.png], graphicFileName(result.title), { type: "image/png" });
          // A new render of the graphic it was opened from (not of a photo drawn on).
          const url = layersUrl(await host.uploadImage(file, isLayersUrl(oldUrl) ? { replaces: oldUrl } : undefined));
          if (session.closed) return;
          const open = view.state.field(field, false);
          const at = open && open.id === id ? open.pos : pos;
          const current = !open?.isNew ? imageAt(view.state, at) : null;
          const alt = result.title || current?.alt || "Graphic";
          if (current) {
            const insert = imageMarkdown({ alt, url, title: current.title });
            closeSession(view, { changes: { from: current.from, to: current.to, insert }, userEvent: "input.layers" });
          } else {
            const markdown = imageMarkdown({ alt, url });
            const change = newGraphicInsert(view.state.doc.toString(), Math.min(at, view.state.doc.length), markdown);
            closeSession(view, { changes: change, userEvent: "input.layers", selection: { anchor: change.from + change.insert.length } });
          }
          view.focus();
          if (oldUrl && oldUrl !== url) host.onReplace?.(oldUrl, url);
          // A step put in between: the steps after it count on from it.
          if (after) void renumberAfter(view, host, url).catch(() => {});
          followGuide();
        },
        onCancel: () => {
          closeSession(view);
          view.focus();
          followGuide();
        },
      });
    } catch (e) {
      if (session.closed) return;
      container.innerHTML = "";
      const msg = document.createElement("div");
      msg.className = "cm-layers-loading cm-layers-error";
      msg.textContent = `Layers couldn't open: ${e instanceof Error ? e.message : String(e)}`;
      const close = document.createElement("button");
      close.type = "button";
      close.textContent = "Close";
      close.addEventListener("click", () => closeSession(view));
      msg.append(" ", close);
      container.append(msg);
    }
  })();
}

// ------------------------------------------------------------ the assembly guide

export const GUIDE_HEADING = "# Assembly guide";
const GUIDE_MARK = /^\*Making the assembly guide[^\n]*\*$/m;
/** The comment under the heading saying which model the guide was drawn from (hidden in the live view). */
const GUIDE_KEY = /^<!-- assembly guide: ([0-9a-z]+) -->$/m;
export const isGuideMarker = (comment: string) => /^<!-- assembly guide: [0-9a-z]+ -->$/.test(comment.trim());

/**
 * What the assembly guide is drawn from, as a short key: the model's
 * version (its parts and joints), its views, steps and the guide's tools.
 * A guide whose key differs is behind.
 */
export function guideKey(model: LayersProjectModel): string {
  const text = JSON.stringify([model.stamp, model.views ?? [], model.defaultView ?? "", model.steps ?? [], model.guide ?? null]);
  // FNV-1a, two ways round, for a key short enough to keep in the text.
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x811c9dc5) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

/** The key the guide in `text` was drawn from: a string, "" for a guide drawn before keys, or null with no guide. */
export function guideKeyIn(text: string): string | null {
  const section = guideSection(text);
  if (section.heading) return null;
  const body = text.slice(section.from, section.to);
  if (GUIDE_MARK.test(body)) return null; // Being drawn now.
  const key = GUIDE_KEY.exec(body);
  if (key) return key[1];
  // A guide from before keys: its pictures alone.
  return graphicsIn(body).length ? "" : null;
}

const guideRuns = new WeakSet<EditorView>();

/** Draws the assembly guide again when the project's model, steps or tools have moved on from the one it was drawn from. */
export async function refreshAssemblyGuide(view: EditorView, host: LayersHost): Promise<boolean> {
  if (view.state.readOnly || !host.loadModel || !host.saveModel || guideRuns.has(view)) return false;
  const had = guideKeyIn(view.state.doc.toString());
  if (had === null) return false;
  const model = await projectModel(host);
  if (!model || guideKey(model) === had) return false;
  if (guideKeyIn(view.state.doc.toString()) !== had) return false;
  await makeAssemblyGuide(view, host);
  return true;
}

/**
 * Where the assembly guide goes in `text`: the body of its "# Assembly
 * guide" section (up to the next heading of that level or higher), or, with
 * no such section, the end of the text with the heading to insert first.
 * A guide drawn before it was a section of its own sits under "## Assembly
 * guide": that counts too (`level` 2), and its heading is made a "#" one.
 * The guide follows the last step, so a printed page carries it too.
 */
export function guideSection(text: string): { from: number; to: number; heading: boolean; level?: number; headingAt?: { from: number; to: number } } {
  const re = /^(#{1,2}) Assembly guide[ \t]*$/m;
  const m = re.exec(text);
  if (!m) return { from: text.length, to: text.length, heading: true };
  const level = m[1].length;
  let from = m.index + m[0].length;
  if (text[from] === "\n") from++;
  const rest = text.slice(from);
  const next = (level === 1 ? /^#[ \t]/m : /^#{1,2}[ \t]/m).exec(rest);
  const to = next ? from + next.index : text.length;
  return { from, to, heading: false, level, headingAt: { from: m.index, to: m.index + m[0].length } };
}

/** Makes a "## Assembly guide" heading the "# Assembly guide" section it now is (true when it did). */
export function upgradeGuideHeading(view: EditorView): boolean {
  if (view.state.readOnly) return false;
  const text = view.state.doc.toString();
  const s = guideSection(text);
  // Only a guide that was drawn there (its pages, not words someone wrote under that heading).
  if (s.level !== 2 || !s.headingAt || guideKeyIn(text) === null) return false;
  view.dispatch({ changes: { ...s.headingAt, insert: GUIDE_HEADING }, userEvent: "input.layers", annotations: Transaction.addToHistory.of(false) });
  return true;
}

/** The text's first heading-one, as the project's name, or "". */
function titleOf(text: string): string {
  for (const m of text.matchAll(/^# (.+)$/gm)) if (!/^Assembly guide\s*$/i.test(m[1].trim())) return m[1].trim();
  return "";
}

/**
 * Draws an assembly guide from the project's model (a cover, Before you
 * start, the parts list and a step per part), uploads each page and puts
 * them under "# Assembly guide" at the end of the text (or in that section,
 * replacing what it held). Layers draws the pages out of sight; a line in
 * the text says how far it has got.
 */
export async function makeAssemblyGuide(view: EditorView, host: LayersHost): Promise<void> {
  if (view.state.readOnly || !host.loadModel || !host.saveModel || guideRuns.has(view)) return;
  guideRuns.add(view);
  try {
    await drawAssemblyGuide(view, host);
  } finally {
    guideRuns.delete(view);
  }
}

async function drawAssemblyGuide(view: EditorView, host: LayersHost): Promise<void> {
  const text = view.state.doc.toString();
  const section = guideSection(text);
  // The pages there now: each new page replaces the one in its place, so old pages don't pile up.
  const old = section.heading ? [] : graphicsIn(text.slice(section.from, section.to)).map(g => g.url);
  const lead = section.heading ? `${text.length && !text.endsWith("\n\n") ? (text.endsWith("\n") ? "\n" : "\n\n") : ""}${GUIDE_HEADING}\n\n` : section.from === section.to || text.slice(section.from, section.to).startsWith("\n") ? "" : "\n";
  const mark = (s: string) => `*Making the assembly guide: ${s}…*`;
  // An old "## Assembly guide" becomes the "#" section it is now.
  const upgrade = section.level === 2 && section.headingAt ? [{ ...section.headingAt, insert: GUIDE_HEADING }] : [];
  view.dispatch({ changes: [...upgrade, { from: section.from, to: section.to, insert: `${lead}${mark("opening the project's model")}\n\n` }], userEvent: "input.layers" });
  const setMark = (replacement: string) => {
    const now = view.state.doc.toString();
    const m = GUIDE_MARK.exec(now);
    if (!m) return false;
    view.dispatch({ changes: { from: m.index, to: m.index + m[0].length, insert: replacement }, userEvent: "input.layers" });
    return true;
  };
  const box = document.createElement("div");
  box.className = "cm-layers-hidden";
  box.style.cssText = "position:fixed;left:-40000px;top:0;width:1200px;height:800px;overflow:hidden;pointer-events:none";
  document.body.appendChild(box);
  let editor: LayersEditor | null = null;
  const lines: string[] = [];
  let key = "";
  try {
    const api = await loadLayers(host.load);
    const model = await projectModel(host);
    if (model) key = guideKey(model);
    editor = api.mount(box, {
      doc: null,
      mode: "inline",
      allowInline: true,
      fetchImage: host.fetchImage ?? defaultFetch,
      listImages: host.listImages,
      listModels: host.listModels,
      wiring: host.wiring,
      fetchModel: host.fetchModel ?? (async (url: string) => (await defaultFetch(url)).arrayBuffer()),
      loadModel: () => projectModel(host),
      saveModel: async (model: LayersProjectModel) => {
        await host.saveModel!(model);
        modelCache.set(host, { at: Date.now(), model: Promise.resolve(model) });
      },
      onDone: () => {},
      onCancel: () => {},
    });
    if (!editor.assemblyGuide) throw new Error("this version of Layers can't draw one");
    await editor.assemblyGuide({
      title: titleOf(text),
      each: async (result, index, total) => {
        setMark(mark(`page ${index + 1} of ${total}, ${result.title || "a page"}`));
        const file = new File([result.png], graphicFileName(result.title), { type: "image/png" });
        const was = old[index];
        const url = layersUrl(await host.uploadImage(file, was && isLayersUrl(was) ? { replaces: was } : undefined));
        lines.push(imageMarkdown({ alt: result.title || `Page ${index + 1}`, url }));
      },
    });
    // Which model it was drawn from, so it's drawn again when that moves on.
    setMark([...(key ? [`<!-- assembly guide: ${key} -->`] : []), ...lines].join("\n\n"));
  } catch (e) {
    const msg = e instanceof Error && e.message ? e.message : String(e);
    // The pages made so far stay; the line says what stopped it.
    setMark([...lines, `*The assembly guide couldn't be finished: ${msg.replace(/\*/g, "")}*`].join("\n\n"));
  } finally {
    editor?.destroy();
    box.remove();
  }
}

/** "/Assembly guide": a booklet of pages drawn from the project's model, in its own "# Assembly guide" section at the end. */
export function assemblyGuideCommand(host: LayersHost): SlashCommand {
  return {
    id: "assembly-guide",
    label: "Assembly guide",
    keywords: ["assembly", "guide", "booklet", "instructions", "steps", "flat-pack", "ikea", "manual", "3d"],
    group: "inline",
    icon: "M2.5 2.5h11v11h-11zM2.5 6.5h11M6.5 6.5v7M8.5 9.5h3M8.5 11.5h3",
    block: true,
    run: (view) => void makeAssemblyGuide(view, host),
  };
}

// ------------------------------------------------------------ the screw inventory

const INVENTORY_MARK = /^\*Drawing the screw inventory[^\n]*\*$/m;

/**
 * Where the screw inventory goes for the cursor at `pos`: the end of the
 * section it's in, the one under the nearest heading-one above it (or the
 * nearest heading of any level, with no heading-one), up to the next
 * heading of that level or higher. With no heading above, the end of the text.
 */
export function inventorySpot(text: string, pos: number): number {
  const heads: { at: number; level: number }[] = [];
  let fence: string | null = null;
  let at = 0;
  for (const line of text.split("\n")) {
    const f = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (f) {
      if (fence === null) fence = f[1][0];
      else if (f[1][0] === fence) fence = null;
    } else if (fence === null) {
      const m = /^ {0,3}(#{1,6})[ \t]/.exec(line);
      if (m) heads.push({ at, level: m[1].length });
    }
    at += line.length + 1;
  }
  const above = heads.filter(h => h.at <= pos);
  const owner = [...above].reverse().find(h => h.level === 1) || above[above.length - 1];
  const next = owner && heads.find(h => h.at > owner.at && h.level <= owner.level);
  let end = next ? next.at : text.length;
  // Before the blank lines that end the section.
  while (end > (owner ? owner.at : 0) && /\s/.test(text[end - 1])) end--;
  return end;
}

/**
 * Draws the screw inventory (every screw and heat-set insert in the
 * project's model, by kind, with counts and a picture of each) out of
 * sight, uploads it and puts it at the end of the cursor's section: in a
 * project, the bottom of its Assembly instructions. A line says how it's going.
 */
export async function makeScrewInventory(view: EditorView, host: LayersHost): Promise<void> {
  if (view.state.readOnly || !host.loadModel || !host.saveModel) return;
  const text = view.state.doc.toString();
  const spot = inventorySpot(text, view.state.selection.main.head);
  const lead = spot === 0 ? "" : "\n\n";
  const mark = "*Drawing the screw inventory…*";
  view.dispatch({ changes: { from: spot, to: spot, insert: `${lead}${mark}` }, userEvent: "input.layers" });
  const setMark = (replacement: string) => {
    const now = view.state.doc.toString();
    const m = INVENTORY_MARK.exec(now);
    if (!m) return false;
    view.dispatch({ changes: { from: m.index, to: m.index + m[0].length, insert: replacement }, userEvent: "input.layers" });
    return true;
  };
  const box = document.createElement("div");
  box.className = "cm-layers-hidden";
  box.style.cssText = "position:fixed;left:-40000px;top:0;width:1200px;height:800px;overflow:hidden;pointer-events:none";
  document.body.appendChild(box);
  let editor: LayersEditor | null = null;
  try {
    const api = await loadLayers(host.load);
    editor = api.mount(box, {
      doc: null,
      mode: "inline",
      allowInline: true,
      title: "Screw inventory",
      fetchImage: host.fetchImage ?? defaultFetch,
      listImages: host.listImages,
      listModels: host.listModels,
      wiring: host.wiring,
      fetchModel: host.fetchModel ?? (async (url: string) => (await defaultFetch(url)).arrayBuffer()),
      loadModel: () => projectModel(host),
      saveModel: async (model: LayersProjectModel) => {
        await host.saveModel!(model);
        modelCache.set(host, { at: Date.now(), model: Promise.resolve(model) });
      },
      onDone: () => {},
      onCancel: () => {},
    });
    if (!editor.screwInventory || !editor.exportResult) throw new Error("this version of Layers can't draw one");
    if (!(await editor.screwInventory())) throw new Error("the project has no screws yet. Put them in with the Screw tool (S) in a 3D scene");
    const result = await editor.exportResult();
    const title = result.title && result.title !== "Untitled" ? result.title : "Screw inventory";
    const file = new File([result.png], graphicFileName(title), { type: "image/png" });
    const url = layersUrl(await host.uploadImage(file));
    setMark(imageMarkdown({ alt: title, url }));
  } catch (e) {
    const msg = e instanceof Error && e.message ? e.message : String(e);
    setMark(`*The screw inventory couldn't be drawn: ${msg.replace(/\*/g, "")}.*`);
  } finally {
    editor?.destroy();
    box.remove();
  }
}

/** "/Screw inventory": every screw and insert in the project, with counts, at the end of the cursor's section. */
export function screwInventoryCommand(host: LayersHost): SlashCommand {
  return {
    id: "screw-inventory",
    label: "Screw inventory",
    keywords: ["screws", "fixings", "fasteners", "hardware", "inserts", "heat-set", "bolts", "inventory", "ikea", "3d"],
    group: "inline",
    icon: "M5 2.5h6M6 2.5v2h4v-2M7 4.5v8.5l1 1 1-1V4.5M7 7h2M7 9h2M7 11h2",
    block: true,
    run: (view) => void makeScrewInventory(view, host),
  };
}

// ------------------------------------------------------------ the wire list

const WIRES_MARK = /^\*Measuring the wires[^\n]*\*$/m;

/**
 * Measures every wire in the project's model (its route in the 3D scenes,
 * plus a little at each end to strip and crimp) and puts the wire list, a
 * Markdown table, at the end of the cursor's section: in a project, the
 * bottom of its Bill of materials, say. Being text, it can be edited after.
 */
export async function makeWireList(view: EditorView, host: LayersHost): Promise<void> {
  if (view.state.readOnly || !host.loadModel) return;
  const text = view.state.doc.toString();
  const spot = inventorySpot(text, view.state.selection.main.head);
  const lead = spot === 0 ? "" : "\n\n";
  view.dispatch({ changes: { from: spot, to: spot, insert: `${lead}*Measuring the wires…*` }, userEvent: "input.layers" });
  const setMark = (replacement: string) => {
    const m = WIRES_MARK.exec(view.state.doc.toString());
    if (!m) return;
    view.dispatch({ changes: { from: m.index, to: m.index + m[0].length, insert: replacement }, userEvent: "input.layers" });
  };
  const box = document.createElement("div");
  box.className = "cm-layers-hidden";
  box.style.cssText = "position:fixed;left:-40000px;top:0;width:1200px;height:800px;overflow:hidden;pointer-events:none";
  document.body.appendChild(box);
  let editor: LayersEditor | null = null;
  try {
    const api = await loadLayers(host.load);
    editor = api.mount(box, {
      doc: null,
      mode: "inline",
      allowInline: true,
      fetchImage: host.fetchImage ?? defaultFetch,
      loadModel: () => projectModel(host),
      ...(host.saveModel ? { saveModel: host.saveModel } : {}),
      onDone: () => {},
      onCancel: () => {},
    });
    if (!editor.wireList) throw new Error("this version of Layers can't measure wires");
    const table = await editor.wireList();
    if (!table) throw new Error("the project has no wires yet. Add them with the Wire tool (W) in a 3D scene");
    setMark(table);
  } catch (e) {
    const msg = e instanceof Error && e.message ? e.message : String(e);
    setMark(`*The wire list couldn't be made: ${msg.replace(/\*/g, "")}.*`);
  } finally {
    editor?.destroy();
    box.remove();
  }
}

/** "/Wire list": every wire in the project, with its ends, colours and cut length, as a table at the end of the cursor's section. */
export function wireListCommand(host: LayersHost): SlashCommand {
  return {
    id: "wire-list",
    label: "Wire list",
    keywords: ["wires", "wiring", "cables", "leads", "harness", "lengths", "cut list", "bom", "3d"],
    group: "inline",
    icon: "M2 12c3 0 3-4 6-4s3-4 6-4M2 10.5v3M14 2.5v3",
    block: true,
    run: (view) => void makeWireList(view, host),
  };
}

// ------------------------------------------------------------ the animated model

/**
 * An animated model's link ends in #animated-model=<key> (a GIF) or
 * #animated-video=<key> (an MP4, played as a looping video): the key is the
 * model (and view) it was drawn from.
 */
const ANIMATION_MARK = /#animated-(?:model|video)(?:=([0-9a-z]*))?$/i;
const ANIMATION_BUSY = /^\*Making the (?:animated model|dropping model|wiring showcase)[^\n]*\*$/m;

/**
 * "explode": coming apart and turning round (/Animated model). "drop": parts
 * falling into place (/Dropping model). "wires": see-through, the wires
 * growing out of their components (/Wiring showcase).
 */
export type AnimationStyle = "explode" | "drop" | "wires";

/** A dropping model's key starts "drop", a wiring showcase's "wires" (the link's mark stays the same, so pages play them the same way). */
const DROP_KEY = "drop";
const WIRES_KEY = "wires";

/** Which animation a key was drawn as. */
export function animationStyleOf(key: string): AnimationStyle {
  return key.startsWith(DROP_KEY) ? "drop" : key.startsWith(WIRES_KEY) ? "wires" : "explode";
}

/** Each animation's file name, what the editor calls it while making it, and its picture's alt text. */
const ANIMATION_NAMES: Record<AnimationStyle, { file: string; what: string; alt: string }> = {
  explode: { file: "animated-model", what: "animated model", alt: "Animated model" },
  drop: { file: "dropping-model", what: "dropping model", alt: "Dropping model" },
  wires: { file: "wiring-showcase", what: "wiring showcase", alt: "Wiring showcase" },
};

export function isAnimationUrl(url: string): boolean {
  return ANIMATION_MARK.test(url.trim());
}

/** What an animated model is drawn from, as a short key: the model's version and the view it's seen from. */
export function animationKey(model: LayersProjectModel, style: AnimationStyle = "explode"): string {
  const view = model.defaultView ? (model.views as { id?: string; camera?: { direction?: unknown } }[] | undefined)?.find(v => v?.id === model.defaultView) : undefined;
  if (style === "drop") return DROP_KEY + hashKey(JSON.stringify([model.stamp, view?.camera?.direction ?? null, model.steps ?? null]));
  if (style === "wires") return WIRES_KEY + hashKey(JSON.stringify([model.stamp, view?.camera?.direction ?? null]));
  return hashKey(JSON.stringify([model.stamp, view?.camera?.direction ?? null]));
}

function hashKey(text: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x811c9dc5) >>> 0;
  }
  return a.toString(36) + b.toString(36);
}

/** The animated models in the text: each one's link, its key and where its Markdown starts. */
export function animationsIn(text: string): { url: string; key: string; at: number }[] {
  const out: { url: string; key: string; at: number }[] = [];
  for (const m of text.matchAll(/!\[[^\]\n]*\]\(\s*<?([^)\s>]+)/g)) {
    const k = ANIMATION_MARK.exec(m[1]);
    if (k) out.push({ url: m[1], key: k[1] || "", at: m.index! });
  }
  return out;
}

const animationRuns = new WeakSet<EditorView>();

/** Draws the animation out of sight and uploads it: its link, marked with the model's key. */
async function drawAnimation(host: LayersHost, progress: (done: number, total: number) => void, replaces?: string, style: AnimationStyle = "explode"): Promise<string> {
  const box = document.createElement("div");
  box.className = "cm-layers-hidden";
  box.style.cssText = "position:fixed;left:-40000px;top:0;width:1200px;height:800px;overflow:hidden;pointer-events:none";
  document.body.appendChild(box);
  let editor: LayersEditor | null = null;
  try {
    const api = await loadLayers(host.load);
    const model = await projectModel(host);
    if (!model || !model.parts.length) throw new Error("the project has no 3D model yet. Make one in a 3D scene (/Graphic, then 3D scene) first");
    editor = api.mount(box, {
      doc: null,
      mode: "inline",
      allowInline: true,
      fetchImage: host.fetchImage ?? defaultFetch,
      listModels: host.listModels,
      fetchModel: host.fetchModel ?? (async (url: string) => (await defaultFetch(url)).arrayBuffer()),
      loadModel: () => projectModel(host),
      saveModel: async (m: LayersProjectModel) => {
        await host.saveModel!(m);
        modelCache.set(host, { at: Date.now(), model: Promise.resolve(m) });
      },
      onDone: () => {},
      onCancel: () => {},
    });
    if (!editor.animatedModel) throw new Error("this version of Layers can't animate the model");
    const upload = async (made: { blob: Blob; type: string }) => {
      const video = made.type === "video/mp4";
      const name = ANIMATION_NAMES[style].file;
      const file = new File([made.blob], `${name}.${video ? "mp4" : "gif"}`, { type: made.type });
      const url = await host.uploadImage(file, replaces ? { replaces: replaces.replace(/#.*$/, "") } : undefined);
      return `${url.trim().replace(/#.*$/, "")}#animated-${video ? "video" : "model"}=${animationKey(model, style)}`;
    };
    const made = await editor.animatedModel({ progress, ...(style !== "explode" ? { style } : {}) });
    if (made.type !== "video/mp4") return await upload(made);
    try {
      return await upload(made);
    } catch {
      // A server that doesn't take video yet: the same animation as a GIF.
      return await upload(await editor.animatedModel({ progress, format: "gif", ...(style !== "explode" ? { style } : {}) }));
    }
  } finally {
    editor?.destroy();
    box.remove();
  }
}

/**
 * "/Animated model": the project's 3D model as a looping animation (fully
 * assembled, coming apart, turning once round, going back together), an
 * MP4 video (a GIF where the browser can't make one) put in where the cursor is. A line says how it's going.
 */
export async function makeAnimatedModel(view: EditorView, host: LayersHost, style: AnimationStyle = "explode"): Promise<void> {
  if (view.state.readOnly || !host.loadModel || !host.saveModel) return;
  const pos = view.state.selection.main.head;
  const { what, alt } = ANIMATION_NAMES[style];
  const mark = (s: string) => `*Making the ${what}${s}…*`;
  const change = newGraphicInsert(view.state.doc.toString(), pos, mark(""));
  view.dispatch({ changes: change, userEvent: "input.layers", selection: { anchor: change.from + change.insert.length } });
  const setMark = (replacement: string) => {
    const m = ANIMATION_BUSY.exec(view.state.doc.toString());
    if (!m) return false;
    view.dispatch({ changes: { from: m.index, to: m.index + m[0].length, insert: replacement }, userEvent: "input.layers" });
    return true;
  };
  let shown = -1;
  try {
    const url = await drawAnimation(host, (done, total) => {
      // Every tenth or so, so the text isn't rewritten each frame.
      const pct = Math.floor((done / total) * 10) * 10;
      if (pct !== shown) {
        shown = pct;
        setMark(mark(`: ${pct}%`));
      }
    }, undefined, style);
    setMark(imageMarkdown({ alt, url }));
  } catch (e) {
    const msg = e instanceof Error && e.message ? e.message : String(e);
    setMark(`*The ${what} couldn't be made: ${msg.replace(/\*/g, "")}.*`);
  }
}

/**
 * Draws the text's animated models again when the project's model (or the
 * view they're seen from) has moved on from the one they were drawn from.
 * Says how many it redrew.
 */
export async function refreshAnimatedModels(view: EditorView, host: LayersHost): Promise<number> {
  if (view.state.readOnly || !host.loadModel || !host.saveModel || animationRuns.has(view)) return 0;
  const model = await projectModel(host);
  if (!model) return 0;
  const behind = animationsIn(view.state.doc.toString()).filter(a => a.key !== animationKey(model, animationStyleOf(a.key)));
  if (!behind.length) return 0;
  animationRuns.add(view);
  let done = 0;
  try {
    // Each style drawn once, then every one of that style behind points at it.
    for (const style of ["explode", "drop", "wires"] as const) {
      const these = behind.filter(b => animationStyleOf(b.key) === style);
      if (!these.length) continue;
      const url = await drawAnimation(host, () => {}, these[0].url, style);
      for (const old of [...new Set(these.map(b => b.url))]) {
        // Each place it's used (the same picture can be in twice).
        const changes = animationsIn(view.state.doc.toString())
          .filter(a => a.url === old)
          .map(a => imageAt(view.state, a.at))
          .flatMap(c => (c ? [{ from: c.from, to: c.to, insert: imageMarkdown({ alt: c.alt || ANIMATION_NAMES[style].alt, url, title: c.title }) }] : []));
        if (!changes.length) continue;
        view.dispatch({ changes, userEvent: "input.layers" });
        host.onReplace?.(old, url);
        done++;
      }
    }
  } finally {
    animationRuns.delete(view);
  }
  return done;
}

/** "/Animated model": the project's model coming apart, turning round and going back together, on a loop. */
export function animatedModelCommand(host: LayersHost): SlashCommand {
  return {
    id: "animated-model",
    label: "Animated model",
    keywords: ["animation", "animated", "explode", "exploded", "spin", "turntable", "rotate", "gif", "mp4", "video", "model", "3d"],
    group: "inline",
    icon: "M8 2.5 12.5 5v5L8 12.5 3.5 10V5zM3.5 5 8 7.5 12.5 5M8 7.5v5M1.5 8.5a6.5 3 0 0 0 13 0",
    block: true,
    run: (view) => void makeAnimatedModel(view, host),
  };
}

/** "/Dropping model": the project's model built up a part at a time, each part falling in and bouncing into place, on a loop. */
export function droppingModelCommand(host: LayersHost): SlashCommand {
  return {
    id: "dropping-model",
    label: "Dropping model",
    keywords: ["animation", "animated", "drop", "falling", "fall", "bounce", "build", "assemble", "gif", "mp4", "video", "model", "3d"],
    group: "inline",
    icon: "M8 1.5v4M6 3.8 8 5.8l2-2M8 8.5 12.5 11 8 13.5 3.5 11zM1.5 15h13",
    block: true,
    run: (view) => void makeAnimatedModel(view, host, "drop"),
  };
}

const modelRuns = new WeakSet<EditorView>();

/**
 * "/Model": the project's 3D model, full screen, with nothing put in the
 * page: the 3D workspace in Model mode (and Steps) without a graphic round
 * it. Once it's saved, the page's 3D pictures say they're behind, and the
 * assembly guide and animated models follow, as after a graphic's scene.
 */
export async function openModel(view: EditorView, host: LayersHost): Promise<boolean> {
  if (view.state.readOnly || !host.loadModel || !host.saveModel || modelRuns.has(view)) return false;
  modelRuns.add(view);
  const box = document.createElement("div");
  box.className = "cm-layers-hidden";
  box.style.cssText = "position:fixed;left:-40000px;top:0;width:1200px;height:800px;overflow:hidden;pointer-events:none";
  document.body.appendChild(box);
  let editor: LayersEditor | null = null;
  let saved = false;
  try {
    const api = await loadLayers(host.load);
    editor = api.mount(box, {
      doc: null,
      mode: "inline",
      allowInline: true,
      fetchImage: host.fetchImage ?? defaultFetch,
      listModels: host.listModels,
      wiring: host.wiring,
      fetchModel: host.fetchModel ?? (async (url: string) => (await defaultFetch(url)).arrayBuffer()),
      loadModel: () => projectModel(host),
      saveModel: async (m: LayersProjectModel) => {
        await host.saveModel!(m);
        modelCache.set(host, { at: Date.now(), model: Promise.resolve(m) });
        saved = true;
      },
      onDone: () => {},
      onCancel: () => {},
    });
    if (!editor.editModel) throw new Error("this version of Layers can't open the model on its own");
    await editor.editModel();
  } catch (e) {
    const msg = e instanceof Error && e.message ? e.message : String(e);
    const pos = view.state.selection.main.head;
    const change = newGraphicInsert(view.state.doc.toString(), pos, `*The model couldn't be opened: ${msg.replace(/\*/g, "")}.*`);
    view.dispatch({ changes: change, userEvent: "input.layers" });
  } finally {
    editor?.destroy();
    box.remove();
    modelRuns.delete(view);
  }
  view.focus();
  if (!saved) return false;
  // Other graphics on the page check whether they're now behind; the guide and animations follow.
  dispatchEvent(new CustomEvent(LAYERS_MODEL_EVENT));
  void refreshAssemblyGuide(view, host).catch(() => {});
  void refreshAnimatedModels(view, host).catch(() => {});
  return true;
}

/** Whether the project's model is open ("/Model", the toolbar or the host's Model tab). */
export function modelOpen(): boolean {
  return !!document.querySelector(".lyr-scene-overlay");
}

/**
 * Closes the open model as Done does, keeping its changes (a host's tab
 * moving away from it, say). Resolves once it has gone.
 */
export async function closeModel(): Promise<void> {
  const done = document.querySelector<HTMLButtonElement>(".lyr-scene-overlay .lyr-done");
  if (!done) return;
  done.click();
  for (let i = 0; i < 200 && document.querySelector(".lyr-scene-overlay"); i++) await new Promise(r => setTimeout(r, 50));
}

/**
 * A still picture of the project's model, assembled, for a host's model
 * card: null when the project has no model (or no 3D scenes).
 */
export async function modelPicture(host: LayersHost, options: { width?: number; height?: number } = {}): Promise<ModelPicture | null> {
  if (!host.loadModel) return null;
  const model = await projectModel(host);
  if (!model || !Array.isArray((model as { parts?: unknown[] }).parts) || !(model as { parts: unknown[] }).parts.length) return null;
  const box = document.createElement("div");
  box.className = "cm-layers-hidden";
  box.style.cssText = "position:fixed;left:-40000px;top:0;width:800px;height:600px;overflow:hidden;pointer-events:none";
  document.body.appendChild(box);
  let editor: LayersEditor | null = null;
  try {
    const api = await loadLayers(host.load);
    editor = api.mount(box, {
      doc: null,
      mode: "inline",
      allowInline: true,
      fetchImage: host.fetchImage ?? defaultFetch,
      fetchModel: host.fetchModel ?? (async (url: string) => (await defaultFetch(url)).arrayBuffer()),
      loadModel: () => projectModel(host),
      saveModel: async () => {},
      onDone: () => {},
      onCancel: () => {},
    });
    return editor.modelPicture ? await editor.modelPicture(options) : null;
  } finally {
    editor?.destroy();
    box.remove();
  }
}

/** "/Model": the project's 3D model, opened straight away, full screen. */
export function modelCommand(host: LayersHost): SlashCommand {
  return {
    id: "model",
    label: "Model",
    keywords: ["model", "3d", "robot", "parts", "joints", "assembly", "build", "cad", "stl", "step", "urdf", "edit model"],
    group: "inline",
    icon: "M8 1.5 14 4.8v6.4L8 14.5 2 11.2V4.8zM2 4.8 8 8.1l6-3.3M8 8.1v6.4",
    block: true,
    run: (view) => void openModel(view, host),
  };
}

/**
 * "/Wiring showcase": the project's model see-through (the printed parts as
 * glass, the electronics solid), each wire growing out of its component to
 * where it ends, on a loop.
 */
export function wiringShowcaseCommand(host: LayersHost): SlashCommand {
  return {
    id: "wiring-showcase",
    label: "Wiring showcase",
    keywords: ["wiring", "wires", "electronics", "see-through", "transparent", "x-ray", "xray", "animation", "animated", "gif", "mp4", "video", "model", "3d"],
    group: "inline",
    icon: "M2.5 13.5c2-5 4-1 5.5-5.5S11.5 4 13.5 2.5M2.5 13.5h0M13.5 2.5h0M1.5 12h2.5v3h-2.5zM12 1h2.5v3H12z",
    block: true,
    run: (view) => void makeAnimatedModel(view, host, "wires"),
  };
}

/** Whether Layers is open in this editor. */
export function layersOpen(view: EditorView): boolean {
  return sessions.has(view);
}

/** "/Graphic": a new Layers graphic where the cursor is. */
export function layersCommand(host: LayersHost): SlashCommand {
  return {
    id: "layers",
    label: "Graphic",
    keywords: ["layers", "graphic", "canvas", "draw", "design", "annotate", "label", "shapes", "arrows", "canva", "picture"],
    group: "inline",
    icon: "M8 1.8 14.5 5 8 8.2 1.5 5zM1.5 8 8 11.2 14.5 8M1.5 11 8 14.2 14.5 11",
    block: true,
    run: (view) => openLayers(view, host, view.state.selection.main.head, host.mode ?? "inline"),
  };
}

const theme = EditorView.theme({
  ".cm-layers-block": { margin: "0.5rem 0 1rem", whiteSpace: "normal", cursor: "default", fontFamily: "var(--font-sans, system-ui)" },
  ".cm-layers-loading": {
    padding: "2.5rem 1rem",
    border: "1px dashed var(--border)",
    borderRadius: "12px",
    textAlign: "center",
    color: "var(--muted)",
    fontSize: "14px",
  },
  ".cm-layers-error": { color: "var(--danger, #b42318)" },
  ".cm-md-image-layers-bar": { position: "absolute", top: "6px", right: "6px", display: "inline-flex", gap: "6px" },
  ".cm-md-image-layers": {
    display: "inline-flex",
    alignItems: "center",
    gap: "6px",
    padding: "5px 10px",
    border: "0",
    borderRadius: "8px",
    background: "rgb(124 58 237 / 0.92)",
    color: "#fff",
    font: "600 13px/1.2 var(--font-sans, system-ui)",
    cursor: "pointer",
    opacity: "0",
    transition: "opacity 0.15s",
    boxShadow: "0 2px 8px rgb(0 0 0 / 0.2)",
  },
  ".cm-md-image-wrap:hover .cm-md-image-layers, .cm-md-image-layers:focus-visible": { opacity: "1" },
  ".cm-md-image-stale-bar": { position: "absolute", bottom: "6px", left: "6px", display: "inline-flex", flexWrap: "wrap", gap: "6px" },
  ".cm-md-image-stale": {
    padding: "5px 10px",
    border: "0",
    borderRadius: "8px",
    background: "#d97706",
    color: "#fff",
    font: "600 13px/1.2 var(--font-sans, system-ui)",
    cursor: "pointer",
    boxShadow: "0 2px 8px rgb(0 0 0 / 0.2)",
  },
  ".cm-md-image-stale:hover:not(:disabled)": { background: "#b45309" },
  ".cm-md-image-stale:disabled": { cursor: "progress", opacity: "0.85" },
  ".cm-md-image-layers:hover": { background: "rgb(109 40 217)" },
});

/** Layers graphics in the live view: the "/Graphic" editor and "Edit graphic" on pictures. */
export function layersBlocks(host: LayersHost): Extension {
  return [
    field,
    decorations,
    theme,
    historyTheme,
    hiddenComments.of(isGuideMarker),
    layersOpener.of({
      open: (view, pos, mode, how) => openLayers(view, host, pos, mode ?? "inline", how),
      status: (url: string, text?: string) => graphicStatus(host, url, text),
      update: (view, url) => updateGraphic(view, host, url),
      pending: async (text) => (await pendingGraphics(host, text)).length,
      updateAll: (view) => updateAllGraphics(view, host),
      progress: (view) => allRuns.get(view) ?? null,
      ...(host.history ? { history: host.history } : {}),
    }),
    // A guide drawn when it sat under "## Assembly guide" becomes its own "#" section.
    ViewPlugin.define((view) => {
      const timer = window.setTimeout(() => upgradeGuideHeading(view), 0);
      return { destroy: () => clearTimeout(timer) };
    }),
    ViewPlugin.define((view) => ({
      // Graphics moved, added or saved: each checks its step number again.
      order: graphicsIn(view.state.doc.toString()).map(g => g.url).join(" "),
      timer: 0,
      update(u: ViewUpdate) {
        if (!u.docChanged) return;
        const order = graphicsIn(u.state.doc.toString()).map(g => g.url).join(" ");
        if (order === this.order) return;
        this.order = order;
        clearTimeout(this.timer);
        this.timer = window.setTimeout(() => dispatchEvent(new CustomEvent(LAYERS_MODEL_EVENT)), 400);
      },
      destroy() {
        const s = sessions.get(view);
        if (s) {
          s.closed = true;
          s.editor?.destroy();
          sessions.delete(view);
        }
      },
    })),
  ];
}
