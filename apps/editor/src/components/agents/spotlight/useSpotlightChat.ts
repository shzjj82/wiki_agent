import type { EditorJsBlock } from "@myblog/shared";
import type EditorJS from "@editorjs/editorjs";
import { useEffect, useRef, useState } from "react";
import { aiChat, aiStatus } from "@/lib/ai/client";
import { insertEditorBlocksAt, saveEditor } from "@/lib/document/insertBlocks";
import {
  aiErrorMessage,
  buildUserChatContent,
  currentBlockIndex,
  parseChatFiles,
  revokeChatPreviews,
  toApiMessages,
  uid,
  type ChatBubble,
  type LocalAttachment,
} from "@/lib/ai/chat";
import { blocksToPreviewMarkdown, markdownToEditorBlocks } from "@/lib/document/markdown";
import { loadWritingPage, saveWritingPage, writingTitle, type WritingThread } from "@/store/writingThreads";
import {
  abortChatTurn,
  appendAssistantDelta,
  beginChatTurn,
  createDeltaCoalescer,
  isAbortError,
  nextChatSignal,
  publishTurnAttachments,
  replaceAssistantBubble,
} from "@/lib/ai/chatTurn";
import { t } from "@/i18n";
import { loadSession } from "@/store/remoteStore";

export type DraftInsert = {
  messageId: string;
  blocks: EditorJsBlock[];
  note?: string;
  markdown: string;
};

type Options = {
  open: boolean;
  /** 写作记录按这篇文章分开存，和知识库对话不是同一份 */
  pageId?: string;
  editor: EditorJS | null;
  insertIndex: number;
  onInserted?: () => void;
};

function upsertThread(threads: WritingThread[], thread: WritingThread): WritingThread[] {
  return [thread, ...threads.filter((item) => item.id !== thread.id)].sort((a, b) => b.updatedAt - a.updatedAt);
}

export function useSpotlightChat({ open, pageId = "", editor, insertIndex, onInserted }: Options) {
  const [enabled, setEnabled] = useState(true);
  const [statusError, setStatusError] = useState("");
  const [needLogin, setNeedLogin] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const [insertingId, setInsertingId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [attachments, setAttachments] = useState<LocalAttachment[]>([]);
  const [quote, setQuote] = useState("");
  const [bubbles, setBubbles] = useState<ChatBubble[]>([]);
  const [threads, setThreads] = useState<WritingThread[]>([]);
  const [threadId, setThreadId] = useState("");
  const [draft, setDraft] = useState<DraftInsert | null>(null);

  const listRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const attachmentsRef = useRef(attachments);
  attachmentsRef.current = attachments;
  const bubblesRef = useRef(bubbles);
  bubblesRef.current = bubbles;
  const threadsRef = useRef(threads);
  threadsRef.current = threads;
  const threadIdRef = useRef(threadId);
  threadIdRef.current = threadId;
  const pageIdRef = useRef(pageId);
  const skipSaveRef = useRef(true);
  const saveTimerRef = useRef(0);

  const persistPage = (id: string, nextThreads: WritingThread[], activeId: string) => {
    threadsRef.current = nextThreads;
    setThreads(nextThreads);
    saveWritingPage(id, { activeId, threads: nextThreads });
  };

  useEffect(() => {
    const prev = pageIdRef.current;
    if (prev && prev !== pageId) {
      const currentId = threadIdRef.current;
      const currentBubbles = bubblesRef.current;
      if (currentId && currentBubbles.length) {
        const title = writingTitle(currentBubbles, t("wikiAsk.untitledChat"));
        const next = upsertThread(threadsRef.current, {
          id: currentId,
          title,
          updatedAt: Date.now(),
          bubbles: currentBubbles,
        });
        saveWritingPage(prev, { activeId: currentId, threads: next });
      }
    }
    revokeChatPreviews(attachmentsRef.current);
    pageIdRef.current = pageId;
    skipSaveRef.current = true;
    abortInFlight();
    const stored = loadWritingPage(pageId);
    const active = stored.threads.find((item) => item.id === stored.activeId) ?? stored.threads[0];
    setThreads(stored.threads);
    setThreadId(active?.id ?? "");
    setBubbles(active?.bubbles ?? []);
    setPrompt("");
    setError("");
    setAttachments([]);
    setQuote("");
    setDraft(null);
  }, [pageId]);

  useEffect(() => {
    if (!pageId) {
      return;
    }
    if (skipSaveRef.current) {
      skipSaveRef.current = false;
      return;
    }
    if (!bubbles.length) {
      return;
    }
    const id = threadIdRef.current || uid();
    if (threadIdRef.current !== id) {
      threadIdRef.current = id;
      setThreadId(id);
    }
    const next = upsertThread(threadsRef.current, {
      id,
      title: writingTitle(bubbles, t("wikiAsk.untitledChat")),
      updatedAt: Date.now(),
      bubbles,
    });
    window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => persistPage(pageId, next, id), 400);
    return () => window.clearTimeout(saveTimerRef.current);
  }, [pageId, bubbles]);

  useEffect(() => {
    return () => {
      const id = pageIdRef.current;
      const currentId = threadIdRef.current;
      const currentBubbles = bubblesRef.current;
      if (!id || !currentId || !currentBubbles.length) {
        return;
      }
      window.clearTimeout(saveTimerRef.current);
      saveWritingPage(id, {
        activeId: currentId,
        threads: upsertThread(threadsRef.current, {
          id: currentId,
          title: writingTitle(currentBubbles, t("wikiAsk.untitledChat")),
          updatedAt: Date.now(),
          bubbles: currentBubbles,
        }),
      });
    };
  }, []);

  const abortInFlight = () => abortChatTurn(abortRef);

  const nextSignal = () => nextChatSignal(abortRef);

  useEffect(() => {
    if (!open) {
      abortInFlight();
      return;
    }
    // 先看本地登录；未登录直接关 AI，不再假装查本地写作代理
    if (!loadSession()?.token) {
      setEnabled(false);
      setNeedLogin(true);
      const msg = aiErrorMessage("UNAUTHORIZED");
      setStatusError(msg);
      setError(msg);
      return () => abortInFlight();
    }
    setNeedLogin(false);
    void aiStatus().then((data) => {
      setEnabled(data.enabled);
      const msg = data.enabled ? "" : aiErrorMessage(data.reason || "AI_NOT_CONFIGURED");
      setStatusError(msg);
      setError(msg);
    });
    return () => abortInFlight();
  }, [open]);


  const openThread = (id: string) => {
    const found = threadsRef.current.find((item) => item.id === id);
    if (!found) {
      return;
    }
    skipSaveRef.current = true;
    threadIdRef.current = id;
    setThreadId(id);
    setBubbles(found.bubbles);
    setDraft(null);
    setPrompt("");
    if (pageId) {
      saveWritingPage(pageId, { activeId: id, threads: threadsRef.current });
    }
  };

  const newThread = () => {
    skipSaveRef.current = true;
    const id = uid();
    threadIdRef.current = id;
    setThreadId(id);
    setBubbles([]);
    setDraft(null);
    setPrompt("");
    setQuote("");
  };

  const deleteThread = (id: string) => {
    const rest = threadsRef.current.filter((item) => item.id !== id);
    if (threadIdRef.current !== id) {
      persistPage(pageId, rest, threadIdRef.current);
      return;
    }
    const next = rest[0];
    skipSaveRef.current = true;
    threadIdRef.current = next?.id ?? "";
    setThreadId(next?.id ?? "");
    setBubbles(next?.bubbles ?? []);
    setDraft(null);
    persistPage(pageId, rest, next?.id ?? "");
  };

  const resetChat = () => {
    abortInFlight();
    setPrompt("");
    setError("");
    setSending(false);
    setInsertingId(null);
    setUploading(false);
    revokeChatPreviews(attachmentsRef.current);
    setAttachments([]);
    setQuote("");
    setDraft(null);
  };

  const addFiles = async (files: File[]) => {
    if (!files.length) {
      return;
    }
    setError("");
    setUploading(true);
    try {
      const next = await parseChatFiles(files);
      setAttachments((prev) => [...prev, ...next]);
    } catch (err) {
      setError(err instanceof Error ? err.message : t("spotlight.attachmentFailed"));
    } finally {
      setUploading(false);
      if (fileRef.current) {
        fileRef.current.value = "";
      }
    }
  };

  const send = async () => {
    const text = prompt.trim();
    const attach = [...attachmentsRef.current];
    if ((!text && !attach.length && !quote) || sending) {
      return;
    }
    if (!enabled) {
      setError(statusError || aiErrorMessage("AI_NOT_CONFIGURED"));
      return;
    }

    const userBubble: ChatBubble = {
      id: uid(),
      role: "user",
      content: buildUserChatContent({
        text,
        quote,
        hasAttachments: attach.length > 0,
      }),
      quote: quote || undefined,
      attachments: attach.length ? attach : undefined,
    };
    const started = beginChatTurn(bubblesRef.current, userBubble);
    const assistantId = started.assistantId;
    const nextBubbles = started.history;
    setBubbles(started.next);
    setPrompt("");
    setQuote("");
    setAttachments([]);
    setError("");
    setSending(true);

    const signal = nextSignal();
    const deltas = createDeltaCoalescer((delta) => {
      setBubbles((prev) => appendAssistantDelta(prev, assistantId, delta));
    });
    try {
      const editorDocument = editor ? await saveEditor(editor) : undefined;
      if (signal.aborted) {
        return;
      }
      const messages = toApiMessages(nextBubbles);
      const published = await publishTurnAttachments(attach, setBubbles, userBubble.id);
      const result = await aiChat(
        {
          messages,
          attachments: published,
          document: editorDocument,
        },
        signal,
        {
          onDelta: (delta) => {
            deltas.push(delta);
          },
        },
      );
      deltas.flush();
      const finalText = result.reply.trim() || t("spotlight.emptyReply");
      setBubbles((prev) => replaceAssistantBubble(prev, assistantId, finalText));
    } catch (err) {
      if (isAbortError(err) || signal.aborted) {
        return;
      }
      setError(aiErrorMessage(err instanceof Error ? err.message : t("spotlight.failedToSend")));
      setBubbles((prev) => prev.filter((item) => item.id !== userBubble.id && item.id !== assistantId));
      setPrompt(text);
      if (userBubble.quote) {
        setQuote(userBubble.quote);
      }
      if (attach.length) {
        setAttachments(attach);
      }
    } finally {
      deltas.flush();
      if (!signal.aborted) {
        setSending(false);
      }
    }
  };

  const tidyAndInsert = async (message: ChatBubble) => {
    if (!editor || insertingId) {
      return;
    }
    if (!enabled) {
      setError(statusError || aiErrorMessage("AI_NOT_CONFIGURED"));
      return;
    }
    const source = message.content.trim();
    if (!source) {
      setError(t("spotlight.nothingToInsert"));
      return;
    }

    setInsertingId(message.id);
    setError("");
    const signal = nextSignal();
    try {
      const editorDocument = await saveEditor(editor);
      if (signal.aborted) {
        return;
      }
      const result = await aiChat(
        {
          messages: [
            ...toApiMessages([message]),
            { role: "user", content: t("spotlight.tidyPrompt") },
          ],
          document: editorDocument,
        },
        signal,
      );
      const blocks = markdownToEditorBlocks(result.reply.trim());
      if (!blocks.length) {
        throw new Error(t("spotlight.nothingToInsert"));
      }
      const at = currentBlockIndex(editor, insertIndex);
      const inserted = await insertEditorBlocksAt(editor, blocks, at);
      onInserted?.();
      const firstId = inserted.blockIds[0];
      if (firstId) {
        requestAnimationFrame(() => {
          window.document
            .querySelector(`.ce-block[data-id="${firstId}"]`)
            ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
      }
    } catch (err) {
      if (isAbortError(err) || signal.aborted) {
        return;
      }
      setError(aiErrorMessage(err instanceof Error ? err.message : t("spotlight.failedToCombine")));
    } finally {
      if (!signal.aborted) {
        setInsertingId(null);
      }
    }
  };

  const summarize = async (messages: ChatBubble[]) => {
    if (!editor || messages.length < 2 || insertingId) {
      return;
    }
    if (!enabled) {
      setError(statusError || aiErrorMessage("AI_NOT_CONFIGURED"));
      return;
    }

    setInsertingId("summary");
    setError("");
    const signal = nextSignal();
    try {
      const editorDocument = await saveEditor(editor);
      if (signal.aborted) {
        return;
      }
      const result = await aiChat(
        {
          messages: [
            ...toApiMessages(messages),
            {
              role: "user",
              content: t("spotlight.combinePrompt"),
            },
          ],
          document: editorDocument,
        },
        signal,
      );
      const blocks = markdownToEditorBlocks(result.reply) as EditorJsBlock[];
      if (!blocks.length) {
        throw new Error("AI_EMPTY_BLOCKS");
      }
      setDraft({
        messageId: "summary",
        blocks,
        markdown: blocksToPreviewMarkdown(blocks),
      });
    } catch (err) {
      if (isAbortError(err) || signal.aborted) {
        return;
      }
      setError(aiErrorMessage(err instanceof Error ? err.message : t("spotlight.failedToCombine")));
    } finally {
      if (!signal.aborted) {
        setInsertingId(null);
      }
    }
  };

  const confirmDraft = async () => {
    if (!editor || !draft || insertingId) {
      return;
    }
    setInsertingId(draft.messageId);
    setError("");
    try {
      const at = currentBlockIndex(editor, insertIndex);
      const inserted = await insertEditorBlocksAt(editor, draft.blocks, at);
      setDraft(null);
      onInserted?.();
      const firstId = inserted.blockIds[0];
      if (firstId) {
        requestAnimationFrame(() => {
          window.document
            .querySelector(`.ce-block[data-id="${firstId}"]`)
            ?.scrollIntoView({ behavior: "smooth", block: "nearest" });
        });
      }
    } catch (err) {
      setError(aiErrorMessage(err instanceof Error ? err.message : t("spotlight.failedToInsert")));
    } finally {
      setInsertingId(null);
    }
  };

  const canSend =
    enabled && !uploading && !sending && Boolean(prompt.trim() || attachments.length || quote);

  return {
    enabled,
    needLogin,
    prompt,
    setPrompt,
    error,
    sending,
    insertingId,
    uploading,
    attachments,
    setAttachments,
    quote,
    setQuote,
    bubbles,
    threads,
    threadId,
    openThread,
    newThread,
    deleteThread,
    draft,
    setDraft,
    listRef,
    fileRef,
    resetChat,
    addFiles,
    send,
    tidyAndInsert,
    summarize,
    confirmDraft,
    canSend,
  };
}
