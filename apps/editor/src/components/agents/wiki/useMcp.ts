import { useCallback, useEffect, useRef, useState } from "react";
import { callMcpTool, listMcpTools, type McpCall } from "@/lib/ai/mcp/client";
import type { McpBridge, McpDecision } from "@/lib/ai/mcp/turn";

const LIST_WAIT_MS = 3000;

export type McpHost = {
  titleOf?: (id: string) => string | undefined;
  beforeWrite?: () => Promise<boolean>;
  afterWrite?: (pageIds: string[]) => Promise<void> | void;
};

export function useMcp({ open, loggedIn, native, host }: { open: boolean; loggedIn: boolean; native: boolean; host?: McpHost }) {
  const [pending, setPending] = useState<McpCall | null>(null);
  const resolver = useRef<((decision: McpDecision) => void) | null>(null);
  const latest = useRef({ native, host });
  latest.current = { native, host };

  useEffect(() => {
    if (open && loggedIn) {
      void listMcpTools();
    }
  }, [open, loggedIn]);

  const decide = useCallback((decision: McpDecision) => {
    const resolve = resolver.current;
    resolver.current = null;
    setPending(null);
    resolve?.(decision);
  }, []);

  useEffect(() => () => resolver.current?.("deny"), []);

  /** 工具默认接入，界面上不单独展示。刚打开就发送时稍等清单，等不到就照常回答 */
  const bridge = async (): Promise<McpBridge | null> => {
    let timer = 0;
    const list = await Promise.race([
      listMcpTools(),
      new Promise<[]>((resolve) => {
        timer = window.setTimeout(() => resolve([]), LIST_WAIT_MS);
      }),
    ]).finally(() => window.clearTimeout(timer));
    if (!list.length) {
      return null;
    }
    const now = latest.current;
    return {
      tools: list,
      native: now.native,
      call: callMcpTool,
      confirm: (call, signal) =>
        new Promise<McpDecision>((resolve) => {
          if (signal.aborted) {
            resolve("deny");
            return;
          }
          const onAbort = () => decide("deny");
          signal.addEventListener("abort", onAbort, { once: true });
          resolver.current = (decision) => {
            signal.removeEventListener("abort", onAbort);
            resolve(decision);
          };
          setPending(call);
        }),
      titleOf: (id) => latest.current.host?.titleOf?.(id),
      beforeWrite: async () => (await latest.current.host?.beforeWrite?.()) ?? true,
      afterWrite: (ids) => latest.current.host?.afterWrite?.(ids),
    };
  };

  return { pending, decide, bridge };
}
