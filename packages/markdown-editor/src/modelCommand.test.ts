// @vitest-environment happy-dom
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { EditorSelection, EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { describe, expect, it } from "vitest";
import { closeModel, modelCommand, modelPicture, openModel, type LayersHost, type LayersProjectModel } from "./layersBlock";

const viewOf = (doc: string, at = doc.length) => new EditorView({ state: EditorState.create({ doc, selection: EditorSelection.cursor(at), extensions: [markdown({ base: markdownLanguage })] }) });
const model: LayersProjectModel = { version: 1, stamp: 5, parts: [{ id: "a" }] };

/** A host whose Layers "opens" the model and, with `save`, saves it as Done would. */
function hostWith(opened: { n: number; saved: number }, { save = false, can = true } = {}): LayersHost {
  return {
    load: async () => ({
      mount: (_el: HTMLElement, o: Record<string, unknown>) => ({
        setMode() {},
        mode: () => "inline" as const,
        destroy() {},
        focus() {},
        ...(can
          ? {
              editModel: async () => {
                opened.n++;
                if (save) await (o.saveModel as (m: LayersProjectModel) => Promise<void>)({ ...model, stamp: 6 });
                return save;
              },
            }
          : {}),
      }),
      readDoc: async () => null,
    }),
    loadModel: async () => model,
    saveModel: async () => {
      opened.saved++;
    },
    uploadImage: async () => "/x",
  };
}

describe("/Model", () => {
  it("is offered as Model", () => {
    const cmd = modelCommand(hostWith({ n: 0, saved: 0 }));
    expect(cmd.id).toBe("model");
    expect(cmd.label).toBe("Model");
    expect(cmd.block).toBe(true);
  });

  it("opens the project's model and puts nothing in the page", async () => {
    const seen = { n: 0, saved: 0 };
    const view = viewOf("# Robot\n\n");
    await openModel(view, hostWith(seen, { save: true }));
    expect(seen).toEqual({ n: 1, saved: 1 });
    expect(view.state.doc.toString()).toBe("# Robot\n\n");
  });

  it("says so in the page when Layers can't open the model", async () => {
    const view = viewOf("# Robot\n\n");
    await openModel(view, hostWith({ n: 0, saved: 0 }, { can: false }));
    expect(view.state.doc.toString()).toContain("*The model couldn't be opened:");
  });

  it("does nothing in a page without a project model", async () => {
    const seen = { n: 0, saved: 0 };
    const view = viewOf("x");
    await openModel(view, { ...hostWith(seen), saveModel: undefined });
    expect(seen.n).toBe(0);
  });
});

describe("the model's picture (a host's model card)", () => {
  const picture = { blob: new Blob(["png"]), width: 480, height: 300, stamp: 5, parts: 1, joints: 0, wires: 0, screws: 0, steps: 0 };
  const hostPic = (loaded: LayersProjectModel | null): LayersHost => ({
    load: async () => ({
      mount: () => ({ setMode() {}, mode: () => "inline" as const, destroy() {}, focus() {}, modelPicture: async () => picture }),
      readDoc: async () => null,
    }),
    loadModel: async () => loaded,
    saveModel: async () => {},
    uploadImage: async () => "/x",
  });

  it("is drawn by Layers from the project's model", async () => {
    expect(await modelPicture(hostPic({ ...model }))).toBe(picture);
  });

  it("is null with no model yet, without loading Layers", async () => {
    expect(await modelPicture(hostPic(null))).toBeNull();
    expect(await modelPicture(hostPic({ version: 1, stamp: 1, parts: [] }))).toBeNull();
  });

  it("openModel says whether Done saved it", async () => {
    expect(await openModel(viewOf("# R\n"), hostWith({ n: 0, saved: 0 }, { save: true }))).toBe(true);
    expect(await openModel(viewOf("# R\n"), hostWith({ n: 0, saved: 0 }, { save: false }))).toBe(false);
  });

  it("closeModel presses the open model's Done", async () => {
    const overlay = document.createElement("div");
    overlay.className = "lyr-scene-overlay";
    overlay.innerHTML = `<button class="lyr-done"></button>`;
    let pressed = 0;
    overlay.querySelector("button")!.addEventListener("click", () => { pressed++; overlay.remove(); });
    document.body.appendChild(overlay);
    await closeModel();
    expect(pressed).toBe(1);
    await closeModel();
    expect(pressed).toBe(1);
  });
});
