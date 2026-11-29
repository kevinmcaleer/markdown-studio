import type { Extension } from "@codemirror/state";
import type { EditorView } from "@codemirror/view";
import type { CodeLanguage } from "../codeLanguages";
import type { CodeEditor, CodeRenderer } from "../codeRenderers";
import type { DraftOptions, DraftState } from "../draft";
import type { ShortcutName } from "../format/formatting";
import type { EditorHint } from "../lint/useWritingLint";
import type { LintRule } from "../lint/rules";
import type { GuideSection } from "./Guide";
import type { MarkdownItInstance } from "../markdown";
import type { ModelPicture } from "../layersBlock";
import type { LanguageRequest } from "../proofing/languageApi";
import type { ProofLanguage } from "../proofing/speller";
import type { InsertTexts, SlashCommand } from "../slashMenu";
import type { HiddenComment } from "../hiddenComments";
import type { SectionRemove } from "../blockRemove";
import type { HostBlock, HostBlockOptions } from "../hostBlock";
import type { LayersOptions } from "../layersBlock";
import type { TableCellAction, TableColumnAction, TableNote, TableRenderer, TableStepper } from "../tableWidget";
import type { VideoRenderer } from "../videosWidget";

// The options `mount()` takes, and the editor it hands back. Every option has
// a default, so `mount(el)` alone gives the full editor.

export type { EditorHint, GuideSection };

/** A built-in toolbar button, by name; "|" draws a separator. */
export type BuiltInTool =
  | "undo"
  | "redo"
  | "heading"
  | "headingBigger"
  | "headingSmaller"
  | "bold"
  | "italic"
  | "strike"
  | "highlight"
  | "code"
  | "link"
  | "bullet"
  | "numbered"
  | "checklist"
  | "outdent"
  | "indent"
  | "quote"
  | "codeBlock"
  | "table"
  | "image"
  | "divider"
  | "model"
  | "clear"
  | "find"
  | "spelling"
  | "outline"
  | "raw"
  | "line-numbers"
  | "preview"
  | "side-by-side"
  | "fullscreen"
  | "guide"
  | "dictate"
  | "|";

/** A host's own button. */
export type ToolbarButton = {
  id: string;
  /** The tooltip and accessible name. */
  label: string;
  /**
   * A 16×16 stroke path ("M2 8h12"), an `<svg>…</svg>` string, or a short
   * text label ("Diagram"). Left out, the label is shown.
   */
  icon?: string;
  /** Runs on click; `button` is the clicked element, to anchor a menu to. */
  run: (editor: MarkdownEditor, button: HTMLButtonElement) => void;
  /** Shows the button as pressed. Asked again after each edit. */
  active?: (editor: MarkdownEditor) => boolean;
};

export type ToolbarItem = BuiltInTool | ToolbarButton;

/** Status bar items, in the order given. */
export type StatusItem = "words" | "chars" | "reading" | "lines" | "cursor" | "draft" | "language" | "lint" | "read-aloud";


export type ImageInfo = {
  url: string;
  alt?: string;
  thumb?: string;
  /** Marks the image as already in the text. Left out, the picker checks
   *  the text for the image's URL itself. */
  used?: boolean;
};

export type Pane = "edit" | "preview" | "split";

/**
 * The host's save state, shown as a cloud at the right end of the toolbar
 * (which stays on screen while scrolling): "saved" a plain cloud, "saving" a
 * cloud with turning arrows, "error" a cloud with a cross. `null` hides it.
 */
export type SaveState = "saved" | "saving" | "error";


export type Stats = { words: number; chars: number; readingMinutes: number; lines: number };

export type EditorEvents = {
  change: string;
  stats: Stats;
  draft: DraftState;
  focus: void;
  blur: void;
  pane: Pane;
  fullscreen: boolean;
};

export type MountOptions = {
  /** The Markdown to start with. On a `<textarea>`, defaults to its value. */
  doc?: string;
  onChange?: (doc: string) => void;
  readOnly?: boolean;

  /** Shown while the document is empty. Defaults to "Start writing…". */
  placeholder?: string;
  autofocus?: boolean;
  /** CSS lengths (numbers are pixels). Defaults: 12rem, no maximum. */
  minHeight?: string | number;
  maxHeight?: string | number;
  /** Defaults to "auto", following the system. */
  theme?: "light" | "dark" | "auto";
  /** Defaults to "auto": each line's own script decides. */
  direction?: "ltr" | "rtl" | "auto";
  /** "built-in" (Hunspell, grammar, Look Up; the default), "native" (the browser's), or "off". */
  spellcheck?: "built-in" | "native" | "off";

  /** Buttons in order, or false for none. Defaults to DEFAULT_TOOLBAR. */
  toolbar?: ToolbarItem[] | false;
  /** The floating toolbar over selected text. Defaults to on. */
  selectionToolbar?: boolean;
  /** Status bar items in order, or false for none. Defaults to DEFAULT_STATUS. */
  status?: StatusItem[] | false;

  /** Commands added to the "/" menu, or a function given the defaults that returns the full list. */
  slashCommands?: SlashCommand[] | ((defaults: SlashCommand[]) => SlashCommand[]);
  /**
   * The host's own topics in the "?" Markdown guide, after the built-in ones
   * (text, pictures, callouts, tables, checking your writing): rows of what to
   * type and what it does, an optional line under them and an optional link
   * to more help.
   */
  guide?: GuideSection[];
  /** EasyMDE-style templates for the link, image, table, horizontal rule and code inserts. */
  insertTexts?: InsertTexts;
  /** Keys for the formatting and view shortcuts: a key to move one, null to turn it off. */
  shortcuts?: Partial<Record<ShortcutName | "fullscreen" | "preview" | "sideBySide", string | null>>;

  /** Stores a pasted, dropped or picked image and returns its URL. Without it, images can't be added. */
  uploadImage?: (file: File) => Promise<string>;
  /**
   * Keeps several images dropped on the text at once without linking them
   * (the host's gallery, say). Without it, they're all linked where they land.
   * One dropped image is always uploaded and linked between the lines it's dropped between.
   */
  addImages?: (files: File[]) => Promise<void>;
  /**
   * Layers graphics (needs `uploadImage`): "/Graphic" draws one where the
   * cursor is, out of text, shapes and pictures, in a Canva-style editor in
   * the page or full screen. It's saved as a picture, `![Title](url#layers)`,
   * whose PNG carries its layers, so "Edit graphic" on it opens it again, and
   * "Draw on it" in any picture's popover starts one over that picture.
   * `load` supplies Layers (packages/layers), which isn't bundled:
   * `{ load: () => import("/js/layers/layers.js") }`.
   */
  layers?: LayersOptions;
  /** Images to pick from in the image picker (the toolbar's image button and "/image"). */
  imageLibrary?: () => Promise<ImageInfo[]>;
  /**
   * Deletes an image from the library: the picker then shows a delete button
   * on each one, and asks first (warning when the text still shows it).
   */
  deleteLibraryImage?: (image: ImageInfo) => Promise<void>;
  images?: {
    /** Defaults to 25 MB. */
    maxBytes?: number;
    /** An `<input accept>` list. Defaults to "image/*". */
    accept?: string;
    onError?: (message: string, file: File) => void;
    /** What `addImages` keeps images in, for the notes ("Added 3 images to the gallery"). Defaults to "the image library". */
    libraryName?: string;
  };

  /**
   * The Preview and Side by side views. `render` turns Markdown into HTML the
   * way the host publishes it; it can return the HTML (or a promise of it), or
   * fill `element` itself and return nothing. Without it the built-in renderer
   * is used, and `markdownIt` can add plugins to that. False hides both views.
   */
  preview?:
    | false
    | {
        render?: (markdown: string, element: HTMLElement) => string | void | Promise<string | void>;
        markdownIt?: (md: MarkdownItInstance) => MarkdownItInstance | void;
        /** Runs after each render, with the preview element (to run mermaid on it, say). */
        afterRender?: (element: HTMLElement) => void;
        /** Classes for the preview element. Defaults to "prose". */
        className?: string;
      };
  /**
   * Fenced blocks to draw in the live view, by language: ```mermaid shows as
   * its diagram, say, and as its source while the cursor is in it. Each one
   * draws `source` into `element` (and may finish later).
   */
  codeRenderers?: Record<string, CodeRenderer>;
  /**
   * Draws a table some other way in the live view: a Videos table as a gallery
   * of thumbnails, say. It's given the table's cells and the heading it sits
   * under, and returns an element, or null to keep the grid. The drawing shows
   * until the table is clicked or the caret moves in, then the grid to edit.
   */
  tableRenderer?: TableRenderer;
  /**
   * Draws a `::: videos` block's cards some other way in the live view (the
   * site's own video cards, say). It's given the block's videos, { id, title }
   * in order, and returns an element, or null for the editor's cards. The
   * drawing shows until it's clicked or the caret moves in, then the lines.
   */
  videoRenderer?: VideoRenderer;
  /**
   * A note shown above a table in the live view: a tip on how to fill in a
   * Bill of Materials, say. It's given the table's cells and the heading it
   * sits under, and returns an element, or null for no note. Clicks in it
   * are the host's to handle.
   */
  tableNote?: TableNote;
  /**
   * HTML comments to hide in the live view: the host's own markers, say. It's
   * given each comment block's text (`<!--` to `-->`) and returns true to hide
   * it. The Raw view still shows them; the writer's other comments stay.
   */
  hiddenComments?: HiddenComment;
  /**
   * Bins on section headings in the live view. It's given each top-level
   * heading's text and level, and returns a name for its section ("Bill of
   * Materials") to give it a bin, or null for none. The bin shows while the
   * pointer is on the heading and takes out the heading and everything under
   * it, up to the next heading at its level or above; an Undo note follows.
   * (Galleries, cards, videos and drawn diagrams always have their own bins.)
   */
  sectionRemove?: SectionRemove;
  /**
   * Page breaks (default off): a line holding only `<!-- page -->` is drawn
   * in the live view as a dashed rule naming the page it starts, and the "/"
   * menu gets a Page break command. For a host that publishes the text a
   * page at a time; anywhere else the comment reads as nothing.
   */
  pageBreaks?: boolean;
  /**
   * Links within the text (default on): the link form lists the text's
   * headings under its URL field, and its pages when `pageBreaks` is on, so a
   * click links to `#heading-id` (or `#page-2`). Ids are made the way
   * kevsrobots' project pages make them: lower case, spaces to dashes, other
   * punctuation dropped, -2, -3 for repeats. A `#heading` link's card takes
   * the caret to that heading. `false` turns the list off.
   */
  linkTargets?: boolean;
  /**
   * `#todo` notes to self (default on): a `#todo what's left` line is marked
   * in the text and listed in a small "N to do" list at the top right, where
   * one click marks it done and takes it out of the text. The "/" menu gets a
   * Todo command. `false` turns all of that off.
   */
  todos?: boolean;
  /**
   * Up and down buttons on whole-number table cells in the live view, shown
   * on hover or focus (Alt+Up and Alt+Down step a focused cell too): a Bill
   * of Materials' Qty column, say. It's given each body cell that is empty or
   * a whole number, with its column's header, row and heading, and returns
   * true or { min, max, step } for buttons, or null for none. A step is an
   * edit to the Markdown, so the cell stays a plain number.
   */
  tableStepper?: TableStepper;
  /**
   * A small button at the right of a body cell in the live view, shown on
   * hover or focus: "New part" on a Bill of Materials row that isn't linked to
   * a catalog part yet, say. It's given each body cell ({ header, row,
   * rowIndex, col, value, heading }, value being the cell's Markdown) and
   * returns { label, title?, icon? (SVG markup), run(cell, button) } or null.
   * What a click does is the host's.
   */
  tableCellAction?: TableCellAction;
  /**
   * An extra entry in a table column's menu (the handle above the column, in
   * the live view) that opens a list of choices: a Bill of Materials' Price
   * column offering currencies, say. It's given the column's header, index,
   * rows and heading, and returns { label, icon?, options } or null. Each
   * option has a label, `checked` for the current one, and `apply(rows)`,
   * which returns the table's rows (header first) as they should be; that
   * is one edit to the Markdown.
   */
  tableColumnAction?: TableColumnAction;
  /**
   * Editors for fenced blocks, by language: while the cursor is in a ```mermaid
   * block, say, it shows as this editor (code beside its live diagram) in place
   * of its lines. Each one mounts into `element`, reports edits with `onChange`
   * and can hand the cursor back with `onExit("before" | "after")`.
   */
  codeEditors?: Record<string, CodeEditor>;
  /**
   * Highlighting for fenced code in more languages, by name: a plain stream
   * parser (`{ token(stream, state), startState? }`, as CodeMirror's
   * StreamLanguage takes), so it can come from another bundle, such as
   * Mermaid Factory's `mermaidStreamParser`. A function resolving to one
   * loads it the first time a fence needs it. Read once, at mount.
   */
  codeLanguages?: Record<string, CodeLanguage>;
  /** Which view to open in. Defaults to "edit". */
  pane?: Pane;
  /** Line numbers beside the live view too (the Raw view has its own, see `raw.lineNumbers`). The "line-numbers" button toggles them. */
  lineNumbers?: boolean;
  /** Start in the Raw view (all the Markdown, line numbers) rather than the live one. */
  raw?: { start?: boolean; lineNumbers?: boolean; tabSize?: number; indentWithTabs?: boolean };

  /** Keeps a draft in this browser and offers it back after a crash or reload. Off without a key. */
  draft?: DraftOptions;

  proofing?: {
    /** A Markdown Studio server for Look Up, LanguageTool grammar and translation ("https://studio.example.com"). */
    languageApiBase?: string;
    /**
     * Sends the language API's requests yourself, in place of `languageApiBase`'s fetch: to add
     * an Authorization header, say. Wrap `MarkdownEditor.fetchLanguageApi` or write your own.
     */
    languageApi?: LanguageRequest;
    /** Where `en-GB.dic` and `en-US.dic` are. Defaults to `dictionaries/` beside the script. */
    dictionaryBase?: string;
    /** The proofing language until the writer picks one. Defaults to en-GB. */
    language?: ProofLanguage;
  };
  /** Writing hints (passive voice, long sentences…) in the status bar. Defaults to on. */
  lint?: boolean;
  /**
   * Writing hint rules this host never wants, such as `["multiple-h1"]` where
   * every section is a `#` heading. They're left out of the hints panel.
   */
  lintSkip?: LintRule[];
  /**
   * The save state to show at the toolbar's right end from the start, for a
   * host that saves the text itself. Change it with `setSaveStatus`. Needs the toolbar.
   */
  saveStatus?: SaveState | null;
  /** The host's own hints, listed above the writing hints. Change them with `setHints`. */
  hints?: EditorHint[];
  /** Opens the outline (the headings) beside the text. */
  outline?: boolean;
  /** Dictation and read aloud, where the browser can. Defaults to off. */
  speech?: boolean;

  /** More CodeMirror extensions (co-editing from "@markdown-studio/markdown-editor/collab", say). */
  extensions?: Extension[];
  /** CodeMirror's undo history. Turn it off when an extension brings its own (co-editing does). */
  history?: boolean;
};

export interface MarkdownEditor {
  /** The element the editor was mounted in (its `.mde` root). */
  readonly element: HTMLElement;
  /** The CodeMirror view, for anything the API doesn't cover. */
  readonly view: EditorView;
  getDoc(): string;
  /** Replaces the whole document (a dropped README, say). It's one step to undo. */
  setDoc(doc: string): void;
  /** The selected text. */
  getSelection(): string;
  /** Puts text in place of the selection, or at the cursor. */
  replaceSelection(text: string): void;
  focus(): void;
  setReadOnly(readOnly: boolean): void;
  setPane(pane: Pane): void;
  setFullscreen(on: boolean): void;
  /** Line numbers beside the live view (the Raw view keeps its own). */
  setLineNumbers(on: boolean): void;
  /** Forgets the stored draft: call it once the host has saved. */
  clearDraft(): void;
  openLinkPopover(): void;
  openImagePicker(anchor?: HTMLElement): void;
  /** Re-runs the preview (after the host's renderer changes, say). */
  refreshPreview(): void;
  /** Opens the spelling check (F7), which steps through each misspelt word from the cursor on. Needs spellcheck on. */
  checkSpelling(): void;
  /** Replaces the host's hints in the hints panel; `[]` clears them. Needs `lint` on. */
  setHints(hints: EditorHint[]): void;
  /**
   * Shows the host's save state at the toolbar's right end; `null` hides it.
   * `message` is the tooltip ("Couldn't save: you're offline", say); each
   * state has its own when it's left out.
   */
  setSaveStatus(state: SaveState | null, message?: string): void;
  /**
   * Puts a box the host fills (`block.element`) in the live view: in place of
   * the picture whose Markdown starts at `pos`, or after the line at `pos`.
   * It keeps its contents while the text changes, until `block.close()`.
   * One per `options.slot` ("default"): kevsrobots edits its wiring diagram
   * in one and shows its Files & Models panel in another.
   */
  openBlock(pos: number, options?: HostBlockOptions): HostBlock;
  /**
   * Takes the lines from `from` to `to` (positions in them) out of the text,
   * with a blank line next to them, and shows "`label` removed · Undo". For a
   * host's own bins, so every bin behaves the same. False when nothing went.
   */
  removeBlock(from: number, to: number, label?: string): boolean;
  /** Takes out the section headed on line `line` (1-based) the same way. */
  removeSection(line: number, label: string): boolean;
  /**
   * Opens the project's 3D model full screen (as "/Model" does). Resolves
   * once it's closed: true when Done saved it. False straight away when the
   * host gave no `layers.loadModel`/`saveModel`, or the editor is read-only.
   */
  openModel(): Promise<boolean>;
  /** Closes the open model as Done does, keeping its changes. */
  closeModel(): Promise<void>;
  /**
   * A still picture of the project's model, assembled, with how many parts,
   * joints, wires, screws and build steps it has: for a model card. Null
   * when there's no model yet (or no `layers`).
   */
  modelPicture(options?: { width?: number; height?: number }): Promise<ModelPicture | null>;
  on<K extends keyof EditorEvents>(event: K, listener: (value: EditorEvents[K]) => void): () => void;
  off<K extends keyof EditorEvents>(event: K, listener: (value: EditorEvents[K]) => void): void;
  /** Takes the editor out of the page; a `<textarea>` it was mounted on comes back. */
  destroy(): void;
}

export const DEFAULT_TOOLBAR: BuiltInTool[] = [
  "undo",
  "redo",
  "|",
  "heading",
  "|",
  "bold",
  "italic",
  "strike",
  "highlight",
  "code",
  "link",
  "|",
  "bullet",
  "numbered",
  "checklist",
  "outdent",
  "indent",
  "|",
  "quote",
  "codeBlock",
  "table",
  "image",
  "divider",
  // The project's 3D model (shown when the host has one: Layers' loadModel and saveModel).
  "model",
  "|",
  "preview",
  "side-by-side",
  "fullscreen",
  "|",
  "spelling",
  "guide",
];

export const DEFAULT_STATUS: StatusItem[] = ["words", "chars", "reading", "cursor", "draft", "language", "lint"];

export const VIEW_SHORTCUTS = { fullscreen: "Mod-Shift-f", preview: "Mod-Shift-p", sideBySide: "F9" };
