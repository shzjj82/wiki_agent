import { describe, expect, it } from "vitest";
import type EditorJS from "@editorjs/editorjs";
import { trySaveEditor } from "@/lib/document/insertBlocks";

describe("trySaveEditor", () => {
  it("returns null when the editor was torn down mid-save", async () => {
    expect(await trySaveEditor(null)).toBeNull();
    expect(await trySaveEditor({} as EditorJS)).toBeNull();
    const broken = {
      save: async () => {
        throw new TypeError("c.save is not a function");
      },
    } as EditorJS;
    expect(await trySaveEditor(broken)).toBeNull();
  });

  it("keeps a valid document", async () => {
    const editor = {
      save: async () => ({ time: 1, version: "2", blocks: [{ id: "a", type: "paragraph", data: { text: "hi" } }] }),
    } as EditorJS;
    await expect(trySaveEditor(editor)).resolves.toEqual({
      time: 1,
      version: "2",
      blocks: [{ id: "a", type: "paragraph", data: { text: "hi" } }],
    });
  });
});
