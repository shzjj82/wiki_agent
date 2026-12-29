/**
 * 用 Markdown 新建、替换、追加文章。命令行和 MCP 共用。
 */

import { createDocument, loadDocument, saveDocument } from "./wiki-cli.mjs";
import { markdownToDocument, parseMarkdown, titleFromMarkdown, withTitle } from "./wiki-markdown.mjs";

function requireBlocks(source) {
  const blocks = parseMarkdown(source);
  if (!blocks.length) throw new Error("Markdown 内容是空的");
  return blocks;
}

const hasHeading = (blocks) => blocks.some((block) => block.type === "header");

async function appendChildLink(session, parentId, link) {
  const parent = await loadDocument(session, parentId);
  const blocks = Array.isArray(parent.body?.blocks) ? parent.body.blocks : [];
  if (blocks.some((block) => block?.type === "pageLink" && String(block.data?.pageId ?? "") === link.pageId)) return;
  await saveDocument(session, {
    ...parent,
    body: {
      ...parent.body,
      blocks: [...blocks, { type: "pageLink", data: { pageId: link.pageId, slug: link.pageId, title: link.title } }],
    },
  });
}

export async function createArticle(session, { markdown, title = "", parentId = null, fallbackTitle = "" }) {
  const blocks = requireBlocks(markdown);
  const heading = hasHeading(blocks);
  const name = title || (heading ? titleFromMarkdown(markdown) : fallbackTitle || titleFromMarkdown(markdown));
  const doc = markdownToDocument(markdown);
  const body = heading && !title ? doc : withTitle(doc, name);
  const created = await createDocument(session, { title: name, body, parentId: parentId || null });
  if (parentId) await appendChildLink(session, parentId, { pageId: created.id, title: created.title });
  return created;
}

export async function updateArticle(session, page, { markdown, title = "", append = false }) {
  const blocks = requireBlocks(markdown);
  let body;
  let name = title || page.title;
  if (append) {
    body = { ...page.body, time: Date.now(), blocks: [...page.body.blocks, ...blocks] };
    if (title) body = withTitle(body, title);
  } else {
    const heading = hasHeading(blocks);
    if (!title && heading) name = titleFromMarkdown(markdown);
    const doc = markdownToDocument(markdown);
    body = heading && !title ? doc : withTitle(doc, name);
  }
  return saveDocument(session, { ...page, title: name, body });
}
