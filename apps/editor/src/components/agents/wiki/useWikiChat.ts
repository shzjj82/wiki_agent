import { useEffect, useRef, useState } from "react";
import type { AiChatMessage } from "@myblog/shared";
import {
  aiChat,
  aiStatus,
  deleteAgentConversation,
  getAgentConversation,
  listAgentConversations,
  type AiChatMode,
  type AiReasoningEffort,
} from "@/lib/ai/client";
import { closeProcess } from "@/lib/ai/chatProcess";
import { runChatTurn, type TurnSnapshot } from "@/lib/ai/mcp/turn";
import { forgetProcess, rememberProcess } from "@/store/chatProcessCache";
import { citePlain } from "@/lib/ai/citeMarks";
import { aiErrorMessage, revokeChatPreview, revokeChatPreviews, uid, type ChatBubble, type LocalAttachment } from "@/lib/ai/chat";
import {
  abortChatTurn,
  beginChatTurn,
  createDeltaCoalescer,
  publishTurnAttachments,
  replaceAssistantBubble,
  startChatController,
} from "@/lib/ai/chatTurn";
import {
  SKILL_SYSTEM,
  extractSkills,
  isDesktopApp,
  loadSkillGrants,
  runSkill,
  saveSkillGrants,
  skillScope,
  type SkillCall,
  type SkillGrants,
} from "@/lib/ai/skills";
import { copyText } from "@/lib/clipboard";
import {
  detailToThread,
  loadActiveThreadId,
  saveActiveThreadId,
  summaryToThread,
  type WikiThread,
} from "@/lib/ai/wikiChatHistory";
import { t } from "@/i18n";
import { useTranslation } from "react-i18next";
import { capImages, readUpload, skillErrorMessage, userContent } from "@/lib/ai/wikiChatPrompt";
import { skillLabel } from "./skills";
import { useMcp, type McpHost } from "./useMcp";

type Options = {
  open: boolean;
  loggedIn: boolean;
  pageId?: string | null;
  mcpHost?: McpHost;
};

const MODE_KEY = "editor:wiki-chat-mode";
const EFFORT_KEY = "editor:wiki-chat-reasoning-effort";

function loadMode(): AiChatMode {
  try {
    return localStorage.getItem(MODE_KEY) === "fast" ? "fast" : "deep";
  } catch {
    return "deep";
  }
}

function saveMode(mode: AiChatMode) {
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* 记不住也不影响这一次 */
  }
}

function loadReasoningEffort(): AiReasoningEffort {
  try {
    const raw = localStorage.getItem(EFFORT_KEY);
    return raw === "low" || raw === "max" ? raw : "high";
  } catch {
    return "high";
  }
}

function saveReasoningEffort(effort: AiReasoningEffort) {
  try {
    localStorage.setItem(EFFORT_KEY, effort);
  } catch {
    /* 记不住也不影响这一次 */
  }
}

function patchAssistant(bubbles: ChatBubble[], assistantId: string, patch: (item: ChatBubble) => ChatBubble): ChatBubble[] {
  return bubbles.map((item) => (item.id === assistantId ? patch(item) : item));
}

export function useWikiChat({ open, loggedIn, pageId, mcpHost }: Options) {
  const { t: tr, i18n } = useTranslation();
  const desktop = isDesktopApp();
  const [prompt, setPrompt] = useState("");
  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
  const [threadId, setThreadId] = useState<string | null>(null);
  const [threads, setThreads] = useState<WikiThread[]>([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [bubbles, setBubbles] = useState<ChatBubble[]>([]);
  const [sending, setSending] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [grants, setGrants] = useState<SkillGrants>(() => loadSkillGrants());
  const [pendingSkills, setPendingSkills] = useState<SkillCall[]>([]);
  const [mode, setModeState] = useState<AiChatMode>(loadMode);
  const [reasoningEffort, setReasoningEffortState] = useState<AiReasoningEffort>(loadReasoningEffort);
  const [deepAvailable, setDeepAvailable] = useState(false);
  const [nativeTools, setNativeTools] = useState(false);
  const [model, setModel] = useState<string | null>(null);
  const mcp = useMcp({ open, loggedIn, native: nativeTools, host: mcpHost });
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const reasoningEffortRef = useRef(reasoningEffort);
  reasoningEffortRef.current = reasoningEffort;
  const deepAvailableRef = useRef(deepAvailable);
  deepAvailableRef.current = deepAvailable;
  const pageIdRef = useRef(pageId);
  pageIdRef.current = pageId;
  const regenerateRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const copiedTimer = useRef(0);
  const sendingRef = useRef(false);
  sendingRef.current = sending;
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const threadIdRef = useRef(threadId);
  threadIdRef.current = threadId;
  const bubblesRef = useRef(bubbles);
  bubblesRef.current = bubbles;

  const clearAttachments = () => {
    revokeChatPreviews(attachmentsRef.current);
    setAttachments([]);
  };

  useEffect(() => {
    if (!open || !loggedIn) {
      return;
    }
    let cancelled = false;
    void aiStatus().then((status) => {
      if (!cancelled) {
        setDeepAvailable(Boolean(status.enabled && status.deep));
        setNativeTools(Boolean(status.clientTools));
        setModel(status.model?.trim() || null);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, loggedIn]);

  const setMode = (next: AiChatMode, effort?: AiReasoningEffort) => {
    setModeState(next);
    saveMode(next);
    if (effort) {
      setReasoningEffortState(effort);
      saveReasoningEffort(effort);
    }
  };

  const setReasoningEffort = (next: AiReasoningEffort) => {
    setReasoningEffortState(next);
    saveReasoningEffort(next);
  };

  useEffect(() => {
    if (!open || !loggedIn) {
      if (!loggedIn) {
        setThreads([]);
        setThreadId(null);
        setBubbles([]);
      }
      return;
    }
    const untitled = tr("wikiAsk.untitledChat");
    let cancelled = false;
    void (async () => {
      try {
        const list = await listAgentConversations(untitled);
        if (cancelled) {
          return;
        }
        setThreads(list.map(summaryToThread));
        const active = loadActiveThreadId();
        if (!active || sendingRef.current) {
          return;
        }
        if (!list.some((item) => item.id === active)) {
          return;
        }
        if (threadIdRef.current === active && bubblesRef.current.length) {
          return;
        }
        const detail = await getAgentConversation(active, untitled);
        if (cancelled || sendingRef.current) {
          return;
        }
        const thread = detailToThread(detail);
        setThreadId(thread.id);
        setBubbles(thread.bubbles);
      } catch {
        if (!cancelled) {
          setError((prev) => prev || tr("wikiAsk.historyLoadFailed"));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, loggedIn, tr]);

  useEffect(() => {
    if (!open || !loggedIn || !historyOpen) {
      return;
    }
    const untitled = tr("wikiAsk.untitledChat");
    let cancelled = false;
    void listAgentConversations(untitled)
      .then((list) => {
        if (!cancelled) {
          setThreads(list.map(summaryToThread));
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [open, loggedIn, historyOpen, tr]);

  const persistGrants = (next: SkillGrants) => {
    setGrants(next);
    saveSkillGrants(next);
  };

  const rememberConversation = (id: string | null | undefined) => {
    if (!id) {
      return;
    }
    threadIdRef.current = id;
    setThreadId(id);
    saveActiveThreadId(id);
  };

  const refreshThreads = async () => {
    const list = await listAgentConversations(tr("wikiAsk.untitledChat"));
    setThreads(list.map(summaryToThread));
  };

  const startNewChat = (isMobile: boolean) => {
    abortRef.current?.abort();
    setSending(false);
    setPendingSkills([]);
    setError("");
    setPrompt("");
    clearAttachments();
    setBubbles([]);
    threadIdRef.current = null;
    setThreadId(null);
    saveActiveThreadId(null);
    if (isMobile) {
      setHistoryOpen(false);
    }
  };

  const openThread = (id: string, isMobile: boolean) => {
    abortRef.current?.abort();
    setSending(false);
    setPendingSkills([]);
    setError("");
    setPrompt("");
    clearAttachments();
    if (isMobile) {
      setHistoryOpen(false);
    }
    rememberConversation(id);
    void (async () => {
      try {
        const detail = await getAgentConversation(id, tr("wikiAsk.untitledChat"));
        const thread = detailToThread(detail);
        setBubbles(thread.bubbles);
        setThreads((prev) => {
          const rest = prev.filter((item) => item.id !== thread.id);
          return [thread, ...rest];
        });
      } catch {
        setError(tr("wikiAsk.historyLoadFailed"));
      }
    })();
  };

  const removeThread = (id: string) => {
    void (async () => {
      try {
        await deleteAgentConversation(id);
        forgetProcess(id);
        setThreads((prev) => prev.filter((item) => item.id !== id));
        if (threadId !== id) {
          return;
        }
        abortRef.current?.abort();
        setSending(false);
        setPendingSkills([]);
        setError("");
        setPrompt("");
        clearAttachments();
        setBubbles([]);
        threadIdRef.current = null;
        setThreadId(null);
        saveActiveThreadId(null);
      } catch {
        setError(tr("wikiAsk.historyLoadFailed"));
      }
    })();
  };

  const addFiles = async (files: File[]) => {
    if (!files.length) {
      return;
    }
    setUploading(true);
    setError("");
    try {
      const next = await readUpload(files);
      setAttachments((prev) => [...prev, ...next]);
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("spotlight.attachmentFailed"));
    } finally {
      setUploading(false);
      if (fileRef.current) {
        fileRef.current.value = "";
      }
      inputRef.current?.focus();
    }
  };

  const stop = () => {
    abortChatTurn(abortRef);
    setSending(false);
    setReplyingId(null);
  };

  const answer = async (history: ChatBubble[], assistantId: string, onFail: () => void) => {
    const user = [...history].reverse().find((item) => item.role === "user" && !item.notice);
    const text = user?.content.trim() ?? "";
    const attach = user?.attachments ?? [];
    const deep = deepAvailableRef.current && modeRef.current === "deep";
    const regenerate = regenerateRef.current;
    regenerateRef.current = false;
    setError("");
    setSending(true);
    setReplyingId(assistantId);
    setPendingSkills([]);
    if (deep) {
      setBubbles((prev) => patchAssistant(prev, assistantId, (item) => ({ ...item, deep: true })));
    }
    const controller = startChatController(abortRef);
    let latest: TurnSnapshot | null = null;
    const apply = () => {
      const snapshot = latest;
      if (snapshot && !controller.signal.aborted) {
        setBubbles((prev) => replaceAssistantBubble(prev, assistantId, snapshot.content, { process: snapshot.process }));
      }
    };
    // 连续到达的片段合成一帧再画
    const frames = createDeltaCoalescer(apply);
    try {
      const uploadedFiles = await publishTurnAttachments(
        attach.filter((item) => (item.kind === "image" ? Boolean(item.file || item.url) : Boolean(item.text.trim()))),
        setBubbles,
        user?.id ?? "",
      );
      const messages: AiChatMessage[] = history
        .map((item) => ({
          role: item.role,
          content:
            item.role === "user"
              ? item.notice
                ? item.content
                : userContent(item.content, item.attachments, tr("wikiAsk.uploaded"), tr("wikiAsk.question"), tr("ai.attachmentsPrompt"))
              : item.content,
        }))
        .filter((item) => item.content.trim());
      if (!messages.length || messages[messages.length - 1]?.role !== "user") {
        messages.push({
          role: "user",
          content: userContent(text, attach, tr("wikiAsk.uploaded"), tr("wikiAsk.question"), tr("ai.attachmentsPrompt")) || tr("ai.attachmentsPrompt"),
        });
      }
      const lastUser = [...messages].reverse().find((item) => item.role === "user") ?? messages[messages.length - 1]!;
      const result = await runChatTurn({
        chat: aiChat,
        signal: controller.signal,
        question: lastUser.content,
        attachments: capImages(uploadedFiles),
        conversationId: threadIdRef.current,
        deep,
        reasoningEffort: deep ? reasoningEffortRef.current : undefined,
        system: desktop ? `${t("wikiAsk.system")}\n${SKILL_SYSTEM}` : t("wikiAsk.system"),
        pageId: pageIdRef.current,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        locale: i18n.language,
        regenerate,
        mcp: await mcp.bridge(),
        onConversationId: rememberConversation,
        onUpdate: (snapshot) => {
          latest = snapshot;
          if (controller.signal.aborted) {
            // 停止时已经发出的写入，等它有了结果再更新这一步
            const items = closeProcess(snapshot.process.items, "stopped");
            setBubbles((prev) => patchAssistant(prev, assistantId, (item) => ({ ...item, process: { items, stopped: true } })));
            return;
          }
          frames.push(".");
        },
      });
      frames.flush();
      const hasSteps = result.steps.length > 0;
      const fallback = result.error || (hasSteps && result.chained) ? "" : tr("spotlight.emptyReply");
      const reply = result.content.trim() || fallback;
      const parsed = deep ? { text: reply, skills: [] as SkillCall[] } : extractSkills(reply);
      if (result.error) {
        setError(aiErrorMessage(result.error instanceof Error ? result.error.message : tr("spotlight.failedToSend")));
      }
      setBubbles((prev) =>
        replaceAssistantBubble(prev, assistantId, parsed.text || (deep || result.chained ? "" : (prev.find((item) => item.id === assistantId)?.content ?? "")), {
          ...(result.sources.length ? { sources: result.sources } : {}),
          ...(result.reasoning ? { reasoning: result.reasoning } : {}),
          ...(hasSteps ? { steps: result.steps } : {}),
          ...(result.chained ? { chained: true } : {}),
          process: result.process,
        }),
      );
      if (result.conversationId && result.process.items.length) {
        rememberProcess(result.conversationId, result.process);
      }
      if (!deep && desktop && parsed.skills.length) {
        setPendingSkills(parsed.skills);
      }
      rememberConversation(result.conversationId);
      void refreshThreads().catch(() => undefined);
    } catch (err) {
      if (controller.signal.aborted) {
        const snapshot = latest as TurnSnapshot | null;
        setBubbles((prev) =>
          prev.flatMap((item) => {
            if (item.id !== assistantId) {
              return [item];
            }
            const content = snapshot?.content ?? item.content;
            const items = closeProcess(snapshot?.process.items ?? [], "stopped");
            if (!content.trim() && !items.length && !deep) {
              return [];
            }
            return [{ ...item, content, ...(snapshot?.chained ? { chained: true } : {}), process: { items, stopped: true } }];
          }),
        );
        void refreshThreads().catch(() => undefined);
        // 已经开始了新的一轮时，不要把它的状态清掉
        if (!abortRef.current) {
          setSending(false);
          setReplyingId(null);
        }
        return;
      }
      setError(aiErrorMessage(err instanceof Error ? err.message : tr("spotlight.failedToSend")));
      onFail();
    } finally {
      frames.flush();
      if (!controller.signal.aborted) {
        abortRef.current = null;
        setSending(false);
        setReplyingId(null);
      }
    }
  };

  const send = async () => {
    const text = prompt.trim();
    if ((!text && !attachments.length) || sending) {
      return;
    }
    if (!loggedIn) {
      setError(tr("wikiAsk.login"));
      return;
    }
    const attach = attachments;
    const user: ChatBubble = { id: uid(), role: "user", content: text, attachments: attach.length ? attach : undefined };
    const started = beginChatTurn(bubbles, user);
    setBubbles(started.next);
    setPrompt("");
    setAttachments([]);
    void answer(started.history, started.assistantId, () => {
      setBubbles((prev) => prev.filter((item) => item.id !== user.id && item.id !== started.assistantId));
      setPrompt(text);
      setAttachments(attach);
    });
  };

  const regenerate = (assistantId: string) => {
    if (sending) {
      return;
    }
    const index = bubbles.findIndex((item) => item.id === assistantId);
    if (index < 0) {
      return;
    }
    let userIndex = -1;
    for (let i = index - 1; i >= 0; i -= 1) {
      if (bubbles[i]?.role === "user" && !bubbles[i]?.notice) {
        userIndex = i;
        break;
      }
    }
    if (userIndex < 0) {
      return;
    }
    const previous = bubbles[index]!;
    const history = bubbles.slice(0, userIndex + 1);
    setBubbles([...history, { id: assistantId, role: "assistant", content: "" }]);
    const lastAssistant = [...bubbles].reverse().find((item) => item.role === "assistant");
    regenerateRef.current = lastAssistant?.id === assistantId && !previous.chained;
    void answer(history, assistantId, () => {
      setBubbles((prev) => prev.map((item) => (item.id === assistantId ? previous : item)));
    });
  };

  const copyReply = async (item: ChatBubble) => {
    const ok = await copyText(citePlain(item.content, item.sources, tr("wikiAsk.citeFrom")));
    if (!ok) {
      setError(tr("wikiAsk.copyFailed"));
      return;
    }
    setCopiedId(item.id);
    window.clearTimeout(copiedTimer.current);
    copiedTimer.current = window.setTimeout(() => {
      setCopiedId((current) => (current === item.id ? null : current));
    }, 1600);
  };

  const allowSkill = async (call: SkillCall, remember: boolean) => {
    const scope = skillScope(call.name);
    if (remember) {
      persistGrants({ ...grants, [scope]: true });
    }
    try {
      const output = await runSkill(call);
      const notice: ChatBubble = {
        id: uid(),
        role: "user",
        notice: true,
        content: tr("wikiAsk.skillResult", { skill: tr(skillLabel[scope]), result: output }),
      };
      const rest = pendingSkills.filter((item) => item !== call);
      setPendingSkills(rest);
      const started = beginChatTurn(bubbles, notice);
      setBubbles(started.next);
      void answer(started.history, started.assistantId, () => {
        setBubbles((prev) => prev.filter((item) => item.id !== notice.id && item.id !== started.assistantId));
      });
    } catch (err) {
      setError(err instanceof Error ? skillErrorMessage(err.message) : tr("wikiAsk.skillFailed"));
    }
  };

  const canSend = loggedIn && !sending && !uploading && Boolean(prompt.trim() || attachments.length);

  return {
    desktop,
    prompt,
    setPrompt,
    attachments,
    setAttachments,
    threadId,
    threads,
    historyOpen,
    setHistoryOpen,
    bubbles,
    sending,
    uploading,
    error,
    copiedId,
    replyingId,
    grants,
    persistGrants,
    pendingSkills,
    setPendingSkills,
    inputRef,
    fileRef,
    startNewChat,
    openThread,
    removeThread,
    addFiles,
    send,
    stop,
    regenerate,
    copyReply,
    mode,
    setMode,
    reasoningEffort,
    setReasoningEffort,
    model,
    deepAvailable,
    allowSkill,
    mcp,
    canSend,
    revokeAttachment: (id: string) =>
      setAttachments((prev) => {
        const drop = prev.find((item) => item.id === id);
        if (drop) {
          revokeChatPreview(drop);
        }
        return prev.filter((item) => item.id !== id);
      }),
  };
}
