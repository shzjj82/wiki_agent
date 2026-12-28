/**
 * 用 Markdown 新建、替换、追加文章。命令行和 MCP 共用。
 */

import { createDocument, saveDocument } from "./wiki-cli.mjs";
import { markdownToDocument, parseMarkdown, titleFromMarkdown, withTitle } from "./wiki-markdown.mjs";

function requireBlocks(source) {
  const blocks = parseMarkdown(source);
  if (!blocks.length) throw new Error("Markdown 内容是空的");
  return blocks;
}

const hasHeading = (blocks) => blocks.some((block) => block.type === "header");

export async function createArticle(session, { markdown, title = "", parentId = null, fallbackTitle = "" }) {
  const blocks = requireBlocks(markdown);
  const heading = hasHeading(blocks);
  const name = title || (heading ? titleFromMarkdown(markdown) : fallbackTitle || titleFromMarkdown(markdown));
  const doc = markdownToDocument(markdown);
  const body = heading && !title ? doc : withTitle(doc, name);
  return createDocument(session, { title: name, body, parentId: parentId || null });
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
