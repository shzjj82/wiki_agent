import { mindElixirToPlaintext, plaintextToMindElixir } from "mind-elixir/plaintextConverter";
import type { MindElixirData, NodeObj } from "mind-elixir";

export type MindMapNode = {
  id: string;
  text: string;
  children: MindMapNode[];
};

export type MindMapData = MindElixirData;

function uid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID().replace(/-/g, "").slice(0, 10);
  }
  return Math.random().toString(36).slice(2, 12);
}

function stripParent(node: NodeObj): NodeObj {
  const { parent: _parent, ...rest } = node;
  return {
    ...rest,
    children: node.children?.map(stripParent),
  };
}

export function persistMindMap(data: MindElixirData): MindElixirData {
  return {
    nodeData: stripParent(data.nodeData),
    arrows: data.arrows ?? [],
    summaries: data.summaries ?? [],
    direction: data.direction,
  };
}

function asElixirNode(value: unknown, fallback: string): NodeObj | null {
  if (!value || typeof value !== "object") {
    return null;
  }
  const row = value as { id?: unknown; topic?: unknown; text?: unknown; children?: unknown };
  const children = Array.isArray(row.children)
    ? row.children.map((child) => asElixirNode(child, "")).filter((child): child is NodeObj => Boolean(child))
    : [];
  const topic = typeof row.topic === "string" ? row.topic : typeof row.text === "string" ? row.text : fallback;
  return {
    id: typeof row.id === "string" && row.id ? row.id : uid(),
    topic,
    expanded: true,
    children,
  };
}

function ensureListOutline(source: string): string {
  const lines = source.replace(/\r\n/g, "\n").split("\n").filter((line) => line.trim());
  if (!lines.length) {
    return "- ";
  }
  if (/^\s*([-*+]|\d+[.)])\s+/.test(lines[0] ?? "")) {
    return lines.join("\n");
  }
  const [first, ...rest] = lines;
  return [`- ${first!.trim()}`, ...rest.map((line) => `  ${line}`)].join("\n");
}

export function elixirFromOutline(source: string, fallbackRoot = ""): MindElixirData {
  try {
    return persistMindMap(plaintextToMindElixir(ensureListOutline(source), fallbackRoot || "Root"));
  } catch {
    return defaultMindMap(fallbackRoot);
  }
}

export function outlineFromElixir(data: MindElixirData): string {
  return mindElixirToPlaintext(persistMindMap(data)).replace(/\n$/, "");
}

export function defaultMindMap(rootText: string): MindElixirData {
  return {
    nodeData: {
      id: uid(),
      topic: rootText,
      expanded: true,
      children: [
        { id: uid(), topic: "", expanded: true, children: [] },
        { id: uid(), topic: "", expanded: true, children: [] },
      ],
    },
    direction: 1,
  };
}

export function normalizeMindMap(data: unknown, fallbackRoot: string): MindElixirData {
  if (data && typeof data === "object") {
    const row = data as Record<string, unknown>;
    if (row.nodeData && typeof row.nodeData === "object") {
      const nodeData = asElixirNode(row.nodeData, fallbackRoot);
      if (nodeData) {
        return persistMindMap({
          nodeData,
          arrows: Array.isArray(row.arrows) ? (row.arrows as MindElixirData["arrows"]) : [],
          summaries: Array.isArray(row.summaries) ? (row.summaries as MindElixirData["summaries"]) : [],
          direction: 1,
        });
      }
    }
    const legacy = asElixirNode(row.root, fallbackRoot);
    if (legacy) {
      return persistMindMap({ nodeData: legacy, direction: 1 });
    }
  }
  if (typeof data === "string" && data.trim()) {
    return elixirFromOutline(data, fallbackRoot);
  }
  return defaultMindMap(fallbackRoot);
}

export function mindMapRoot(data: unknown, fallbackRoot = ""): NodeObj {
  return normalizeMindMap(data, fallbackRoot).nodeData;
}

export function toMindMapNode(node: NodeObj): MindMapNode {
  return {
    id: node.id,
    text: node.topic ?? "",
    children: (node.children ?? []).map(toMindMapNode),
  };
}

export function mindMapTexts(node: NodeObj): string[] {
  return [node.topic ?? "", ...(node.children ?? []).flatMap(mindMapTexts)].map((text) => text.trim()).filter(Boolean);
}

export function mindMapHasContent(node: NodeObj): boolean {
  return mindMapTexts(node).length > 0;
}

/** 兼容旧测试与 Markdown 围栏：大纲转成节点树。 */
export function treeFromOutline(source: string, fallbackRoot = ""): MindMapNode {
  return toMindMapNode(elixirFromOutline(source, fallbackRoot).nodeData);
}

export function outlineFromTree(root: MindMapNode): string {
  return outlineFromElixir({
    nodeData: {
      id: root.id,
      topic: root.text,
      children: root.children.map((child) => ({
        id: child.id,
        topic: child.text,
        children: toElixirChildren(child),
      })),
    },
  });
}

function toElixirChildren(node: MindMapNode): NodeObj[] {
  return node.children.map((child) => ({
    id: child.id,
    topic: child.text,
    children: toElixirChildren(child),
  }));
}
