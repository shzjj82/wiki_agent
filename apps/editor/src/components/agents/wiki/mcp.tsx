import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { ChatMarkdown } from "@/components/agents/chat/ChatMarkdown";
import type { McpCall } from "@/lib/ai/mcp/client";
import type { McpDecision } from "@/lib/ai/mcp/turn";
import { toolMeta } from "./tools";

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function McpConfirm({
  call,
  titleOf,
  onDecide,
}: {
  call: McpCall;
  titleOf?: (id: string) => string | undefined;
  onDecide: (decision: McpDecision) => void;
}) {
  const { t: tr } = useTranslation();
  const meta = toolMeta(call.name);
  const Icon = meta.icon;
  const id = text(call.args.id);
  const parentId = text(call.args.parent_id);
  const title = text(call.args.title);
  const markdown = text(call.args.markdown);
  const target = id ? (titleOf?.(id) ?? id) : "";
  const known = meta.label !== "wikiAsk.toolOther";
  const facts = known
    ? [
        target ? tr("wikiAsk.mcpTarget", { title: target }) : "",
        title ? tr("wikiAsk.mcpNewTitle", { title }) : "",
        parentId ? tr("wikiAsk.mcpParent", { title: titleOf?.(parentId) ?? parentId }) : "",
      ].filter(Boolean)
    : Object.entries(call.args)
        .filter(([key]) => key !== "markdown")
        .map(([key, value]) => `${key}: ${String(value)}`);
  const ask = tr("wikiAsk.mcpAsk", { action: known ? tr(meta.label) : call.name });
  const destructive = call.name === "update_article";
  return (
    <div className="shrink-0 px-3 pt-2" role="alertdialog" aria-label={ask}>
      <div className="rounded-xl border border-border bg-muted/40 p-3 text-sm">
        <p className="flex items-center gap-1.5 font-medium">
          <Icon size={15} className="shrink-0" />
          {ask}
        </p>
        {facts.map((fact) => (
          <p key={fact} className="mt-1 text-xs break-words text-muted-foreground">
            {fact}
          </p>
        ))}
        {destructive ? (
          <p className="mt-1 text-xs text-destructive">{call.args.force === true ? tr("wikiAsk.mcpForceWarn") : tr("wikiAsk.mcpReplaceWarn")}</p>
        ) : null}
        {markdown ? (
          <div className="mt-2 max-h-[min(10rem,22vh)] overflow-y-auto rounded-lg bg-background px-2.5 py-2">
            <ChatMarkdown content={markdown} compact />
          </div>
        ) : null}
        <div className="mt-2.5 flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" size="sm" onClick={() => onDecide("deny")}>
            {tr("wikiAsk.skillDeny")}
          </Button>
          {destructive ? null : (
            <Button type="button" variant="outline" size="sm" onClick={() => onDecide("turn")}>
              {tr("wikiAsk.mcpAllowTurn")}
            </Button>
          )}
          <Button type="button" size="sm" onClick={() => onDecide("once")}>
            {tr("wikiAsk.mcpAllow")}
          </Button>
        </div>
      </div>
    </div>
  );
}
