import { beforeEach, describe, expect, it, vi } from "vitest";
import { fileFromDataUrl, filesFromClipboard, publishChatAttachments } from "@/lib/ai/publishAttachments";
import { uploadChatImage } from "@/store/fileStore";
import { loadSession } from "@/store/remoteStore";

vi.mock("@/store/fileStore", () => ({
  uploadChatImage: vi.fn(),
}));

vi.mock("@/store/remoteStore", () => ({
  loadSession: vi.fn(),
}));

describe("fileFromDataUrl", () => {
  it("rebuilds a file from a png data url", () => {
    const file = fileFromDataUrl("data:image/png;base64,iVBORw0KGgo=", "shot.png");
    expect(file).not.toBeNull();
    expect(file?.name).toBe("shot.png");
    expect(file?.type).toBe("image/png");
    expect(file?.size).toBeGreaterThan(0);
  });

  it("rejects non-image urls", () => {
    expect(fileFromDataUrl("https://cdn.example/a.png", "a.png")).toBeNull();
  });
});

describe("filesFromClipboard", () => {
  it("reads files and falls back to clipboard items", () => {
    const file = new File(["x"], "a.png", { type: "image/png" });
    const data = {
      files: [file],
      items: [],
    } as unknown as DataTransfer;
    expect(filesFromClipboard(data)).toEqual([file]);

    const itemFile = new File(["y"], "b.png", { type: "image/png" });
    const items = {
      files: [],
      items: [{ kind: "file", getAsFile: () => itemFile }],
    } as unknown as DataTransfer;
    expect(filesFromClipboard(items)).toEqual([itemFile]);
  });
});

describe("publishChatAttachments", () => {
  beforeEach(() => {
    vi.mocked(loadSession).mockReturnValue({
      baseUrl: "",
      token: "t",
      username: "u",
    });
    vi.mocked(uploadChatImage).mockReset();
  });

  it("uploads the original file and sends only the remote url", async () => {
    const file = new File(["png"], "a.png", { type: "image/png" });
    vi.mocked(uploadChatImage).mockResolvedValue("https://cdn.example/a.png");
    const published = await publishChatAttachments([
      { id: "1", kind: "image", name: "a.png", url: "blob:local", file },
    ]);
    expect(uploadChatImage).toHaveBeenCalledWith(expect.objectContaining({ token: "t" }), file);
    expect(published).toEqual([{ kind: "image", name: "a.png", url: "https://cdn.example/a.png" }]);
    expect(JSON.stringify(published)).not.toContain("blob:");
    expect(JSON.stringify(published)).not.toContain("data:image");
  });

  it("uploads the original chat file and keeps the remote url", async () => {
    const file = new File(["sheet"], "月报.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    vi.mocked(uploadChatImage).mockResolvedValue("https://cdn.example/a.xlsx");
    const published = await publishChatAttachments([
      { id: "1", kind: "text", name: "月报.xlsx", text: "表格", file },
    ]);
    expect(uploadChatImage).toHaveBeenCalledWith(expect.objectContaining({ token: "t" }), file);
    expect(published).toEqual([{ kind: "text", name: "月报.xlsx", text: "表格", url: "https://cdn.example/a.xlsx" }]);
  });

  it("still sends extracted file text when the original upload fails", async () => {
    const file = new File(["sheet"], "月报.xlsx");
    vi.mocked(uploadChatImage).mockResolvedValue(null);
    const published = await publishChatAttachments([{ id: "1", kind: "text", name: "月报.xlsx", text: "表格", file }]);
    expect(published).toEqual([{ kind: "text", name: "月报.xlsx", text: "表格" }]);
  });

  it("does not fall back to sending base64 when upload fails", async () => {
    const file = new File(["png"], "a.png", { type: "image/png" });
    vi.mocked(uploadChatImage).mockResolvedValue(null);
    await expect(
      publishChatAttachments([{ id: "1", kind: "image", name: "a.png", url: "blob:local", file }]),
    ).rejects.toThrow(/上传失败|upload/i);
  });
});
