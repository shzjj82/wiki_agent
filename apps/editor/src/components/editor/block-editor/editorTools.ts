import type { MutableRefObject } from "react";
import Delimiter from "@editorjs/delimiter";
import Header from "@editorjs/header";
import List from "@editorjs/list";
import Quote from "@editorjs/quote";
import { TableBlockTool } from "./tools/TableBlockTool";
import { AiAssistTriggerTool } from "./tools/AiAssistTriggerTool";
import { ColorBackgroundSlashTool, ColorTextSlashTool } from "./tools/ColorSlashTool";
import { AskAiInlineTool } from "./tools/AskAiInlineTool";
import { ClearFormatInlineTool, TextColorInlineTool } from "./tools/FormatInlineTool";
import { BoldInlineTool, InlineCodeTool, StrikeInlineTool, UnderlineInlineTool } from "./tools/MarkInlineTool";
import CommentInlineTool from "./tools/CommentInlineTool";
import { t as translate } from "@/i18n";
import { LinkInlineTool, type LinkPage } from "./tools/LinkInlineTool";
import { PageLinkTool, type PageLinkData } from "./tools/PageLinkTool";
import { AttachmentTool } from "./tools/AttachmentTool";
import { ImageBlockTool } from "./tools/ImageBlockTool";
import { TodoBlockTool, type TodoBlockDetailRequest } from "./tools/TodoBlockTool";
import { VideoBlockTool } from "./tools/VideoBlockTool";
import { CodeBlockTool } from "./tools/CodeBlockTool";
import { ToggleBlockTool } from "./tools/ToggleBlockTool";
import type { AttachmentData } from "@/store/fileStore";
import { menuIcons } from "./format/menuIcons";
import type { ColorStyle } from "./format/useColorStyle";
import type { TFunction } from "i18next";

export type EditorToolHost = {
  inlineToolbar: string[];
  embed: boolean;
  snapshot: boolean;
  t: TFunction;
  readColorStyleRef: MutableRefObject<() => ColorStyle>;
  linkPagesRef: MutableRefObject<LinkPage[]>;
  pageIdRef: MutableRefObject<string | undefined>;
  onTodoDetailRef: MutableRefObject<((request: TodoBlockDetailRequest) => void) | undefined>;
  confirmRemoveRef: MutableRefObject<(name: string) => Promise<boolean>>;
  onAskRef: MutableRefObject<((text: string) => void) | undefined>;
  onOpenRef: MutableRefObject<((pageId: string) => void) | undefined>;
  resolveTitleRef: MutableRefObject<((pageId: string) => string | undefined) | undefined>;
  onCreateRef: MutableRefObject<(() => Promise<PageLinkData>) | undefined>;
  onUploadRef: MutableRefObject<((file: File) => Promise<AttachmentData>) | undefined>;
  onOpenFileRef: MutableRefObject<((data: AttachmentData, replace: (next: AttachmentData) => void) => void) | undefined>;
  onConfirmDeleteRef: MutableRefObject<((name: string) => Promise<boolean>) | undefined>;
  onAiRef: MutableRefObject<((blockIndex: number) => void) | undefined>;
};

/** Editor.js 工具表。页面和嵌入态共用同一套注册，产品开关留在调用方。 */
export function createEditorTools(host: EditorToolHost) {
  const { inlineToolbar, embed, t } = host;
  return {
    bold: { class: BoldInlineTool as unknown as typeof Header },
    underline: { class: UnderlineInlineTool as unknown as typeof Header },
    strike: { class: StrikeInlineTool as unknown as typeof Header },
    inlineCode: { class: InlineCodeTool as unknown as typeof Header },
    textColor: {
      class: TextColorInlineTool as unknown as typeof Header,
      config: { readStyle: () => host.readColorStyleRef.current() },
    },
    clearFormat: { class: ClearFormatInlineTool as unknown as typeof Header },
    paragraph: {
      config: { preserveBlank: true },
      toolbox: { icon: menuIcons.text },
    },
    link: {
      class: LinkInlineTool as unknown as typeof Header,
      config: {
        pages: () => host.linkPagesRef.current,
      },
    },
    header: {
      class: Header,
      inlineToolbar,
      config: { placeholder: t("blockEditor.heading"), levels: [1, 2, 3, 4], defaultLevel: 1 },
      toolbox: [
        { title: "Heading 1", icon: menuIcons.h1, data: { level: 1 } },
        { title: "Heading 2", icon: menuIcons.h2, data: { level: 2 } },
        { title: "Heading 3", icon: menuIcons.h3, data: { level: 3 } },
        { title: "Heading 4", icon: menuIcons.h4, data: { level: 4 } },
      ],
    },
    list: {
      class: List,
      inlineToolbar,
      toolbox: [
        { title: "Unordered List", icon: menuIcons.ul, data: { style: "unordered" } },
        { title: "Ordered List", icon: menuIcons.ol, data: { style: "ordered" } },
      ],
    },
    ...(embed
      ? {}
      : {
          todo: {
            class: TodoBlockTool as unknown as typeof Header,
            config: {
              // 没有页面 id，待办块就不会去拉列表
              getPageId: () => (host.snapshot ? "" : (host.pageIdRef.current ?? "")),
              onOpenDetail: (request: TodoBlockDetailRequest) => host.onTodoDetailRef.current?.(request),
              confirmRemove: (name: string) => host.confirmRemoveRef.current(name),
            },
          },
        }),
    quote: {
      class: Quote,
      inlineToolbar,
      config: { quotePlaceholder: t("blockEditor.quote"), captionPlaceholder: t("blockEditor.caption") },
      toolbox: { icon: menuIcons.quote },
    },
    toggle: {
      class: ToggleBlockTool as unknown as typeof Header,
      inlineToolbar,
      toolbox: { icon: menuIcons.toggle },
    },
    delimiter: {
      class: Delimiter,
      toolbox: { icon: menuIcons.line },
    },
    code: {
      class: CodeBlockTool as unknown as typeof Header,
    },
    table: {
      class: TableBlockTool as unknown as typeof Header,
      inlineToolbar,
      toolbox: { icon: menuIcons.table },
    },
    ...(embed
      ? {}
      : {
          askAi: {
            class: AskAiInlineTool as unknown as typeof Header,
            config: {
              onAsk: (text: string) => host.onAskRef.current?.(text),
            },
          },
          comment: {
            class: CommentInlineTool as unknown as typeof Header,
          },
          pageLink: {
            class: PageLinkTool as unknown as typeof Header,
            config: {
              onOpen: (page: PageLinkData) => host.onOpenRef.current?.(page.pageId),
              resolveTitle: (pageId: string) => host.resolveTitleRef.current?.(pageId),
              createChild: () => {
                const create = host.onCreateRef.current;
                if (!create) {
                  return Promise.reject(new Error(translate("app.failedToCreatePage")));
                }
                return create();
              },
            },
          },
        }),
    image: {
      class: ImageBlockTool as unknown as typeof Header,
      config: {
        upload: (file: File) => {
          const upload = host.onUploadRef.current;
          return upload ? upload(file) : Promise.reject(new Error(t("attachment.uploadFailed")));
        },
      },
    },
    video: {
      class: VideoBlockTool as unknown as typeof Header,
    },
    attachment: {
      class: AttachmentTool as unknown as typeof Header,
      config: {
        upload: (file: File) => {
          const upload = host.onUploadRef.current;
          return upload ? upload(file) : Promise.reject(new Error(t("attachment.uploadFailed")));
        },
        onOpen: (data: AttachmentData, replace: (next: AttachmentData) => void) => host.onOpenFileRef.current?.(data, replace),
        confirmDelete: (name: string) => host.onConfirmDeleteRef.current?.(name) ?? Promise.resolve(true),
      },
    },
    ...(embed
      ? {}
      : {
          aiAssist: {
            class: AiAssistTriggerTool as unknown as typeof Header,
            config: {
              onInvoke: ({ blockIndex }: { blockIndex: number }) => host.onAiRef.current?.(blockIndex),
            },
          },
        }),
    colorText: {
      class: ColorTextSlashTool as unknown as typeof Header,
    },
    colorBackground: {
      class: ColorBackgroundSlashTool as unknown as typeof Header,
    },
  };
}
