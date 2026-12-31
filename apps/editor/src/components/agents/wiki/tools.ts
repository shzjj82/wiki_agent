import { BookOpen, FilePen, FilePlus, FileText, List, ListTree, Search, Wrench, type LucideIcon } from "lucide-react";

const TOOLS = {
  search_articles: { icon: Search, label: "wikiAsk.toolSearch", live: "wikiAsk.liveSearch" },
  list_articles: { icon: List, label: "wikiAsk.toolList", live: "wikiAsk.liveList" },
  read_article: { icon: BookOpen, label: "wikiAsk.toolRead", live: "wikiAsk.liveRead" },
  create_article: { icon: FilePlus, label: "wikiAsk.toolCreate", live: "wikiAsk.liveWrite" },
  append_article: { icon: FileText, label: "wikiAsk.toolAppend", live: "wikiAsk.liveWrite" },
  update_article: { icon: FilePen, label: "wikiAsk.toolUpdate", live: "wikiAsk.liveWrite" },
  sync_subpages: { icon: ListTree, label: "wikiAsk.toolSync", live: "wikiAsk.liveWrite" },
} as const;

type ToolMeta = { icon: LucideIcon; label: (typeof TOOLS)[keyof typeof TOOLS]["label"] | "wikiAsk.toolOther"; live: (typeof TOOLS)[keyof typeof TOOLS]["live"] | "wikiAsk.liveTool" };

const WRITES = new Set(["create_article", "append_article", "update_article", "sync_subpages"]);

export function isWriteTool(tool: string): boolean {
  return WRITES.has(tool);
}

export function toolMeta(tool: string): ToolMeta {
  return Object.hasOwn(TOOLS, tool) ? TOOLS[tool as keyof typeof TOOLS] : { icon: Wrench, label: "wikiAsk.toolOther", live: "wikiAsk.liveTool" };
}
