/**
 * 用 Markdown 新建、替换、追加文章。命令行和 MCP 共用。
 */

import { createDocument, listDocuments, loadDocument, saveDocument } from "./wiki-cli.mjs";
import { markdownToDocument, pageLinkBlock, parseMarkdown, titleFromMarkdown, withChildLinks, withTitle } from "./wiki-markdown.mjs";

const VERSION_CONFLICT = "VERSION_CONFLICT";
const queues = new Map();

function requireBlocks(source) {
  const blocks = parseMarkdown(source);
  if (!blocks.length) throw new Error("Markdown 内容是空的");
  return blocks;
}

const hasHeading = (blocks) => blocks.some((block) => block.type === "header");
const isConflict = (err) => err instanceof Error && err.message === VERSION_CONFLICT;

/** 同一篇文章的写入排队执行，避免并发新建子页面时互相覆盖父页 */
function serial(id, task) {
  const previous = queues.get(id) ?? Promise.resolve();
  const run = previous.then(task, task);
  const tail = run.catch(() => undefined);
  queues.set(id, tail);
  void tail.then(() => {
    if (queues.get(id) === tail) queues.delete(id);
  });
  return run;
}

async function withRetry(task) {
  for (let attempt = 0; ; attempt += 1) {
    try {
      return await task();
    } catch (err) {
      if (!isConflict(err) || attempt >= 4) throw err;
    }
  }
}

export async function childPages(session, id) {
  return (await listDocuments(session)).filter((row) => row.parentId === id).map((row) => ({ id: row.id, title: row.title }));
}

function hasPageLink(blocks, id) {
  return (Array.isArray(blocks) ? blocks : []).some(
    (block) =>
      (block?.type === "pageLink" && String(block.data?.pageId || block.data?.slug || "") === id) ||
      (block?.type === "toggle" && hasPageLink(block.data?.blocks, id)),
  );
}

function appendChildLink(session, parentId, link) {
  return serial(parentId, () =>
    withRetry(async () => {
      const parent = await loadDocument(session, parentId);
      const blocks = Array.isArray(parent.body?.blocks) ? parent.body.blocks : [];
      if (hasPageLink(blocks, link.pageId)) return;
      await saveDocument(session, {
        ...parent,
        body: { ...parent.body, blocks: [...blocks, pageLinkBlock(link.pageId, link.title)] },
      });
    }),
  );
}

export async function createArticle(session, { markdown, title = "", parentId = null, fallbackTitle = "" }) {
  const blocks = requireBlocks(markdown);
  const heading = hasHeading(blocks);
  const name = title || (heading ? titleFromMarkdown(markdown) : fallbackTitle || titleFromMarkdown(markdown));
  const doc = markdownToDocument(markdown);
  const body = heading && !title ? doc : withTitle(doc, name);
  if (parentId) await loadDocument(session, parentId);
  const created = await createDocument(session, { title: name, body, parentId: parentId || null });
  if (!parentId) return created;
  try {
    await appendChildLink(session, parentId, { pageId: created.id, title: created.title });
  } catch (err) {
    // 子页面已经建好，这里报错会让调用方重复新建
    const reason = err instanceof Error ? err.message : String(err);
    return { ...created, parentId, warning: `子页面已新建，但父页正文里的链接没有加上（${reason}）。可以用 sync_subpages 补上` };
  }
  return { ...created, parentId };
}

/** 忽略子页面块后的正文，用来判断别处的改动是不是只加了子页面 */
function contentKey(body) {
  return JSON.stringify((body?.blocks ?? []).filter((block) => block?.type !== "pageLink"));
}

export async function updateArticle(session, page, { markdown, title = "", append = false }) {
  const blocks = requireBlocks(markdown);
  return serial(page.id, () =>
    withRetry(async () => {
      const latest = await loadDocument(session, page.id);
      if (!append && latest.updatedAt !== page.updatedAt && contentKey(latest.body) !== contentKey(page.body)) {
        throw new Error("这篇文章在别处被修改了，请重新读取后再更新");
      }
      const children = await childPages(session, page.id);
      let body;
      let name = title || latest.title;
      if (append) {
        body = { ...latest.body, time: Date.now(), blocks: [...latest.body.blocks, ...blocks] };
        if (title) body = withTitle(body, title);
      } else {
        const heading = hasHeading(blocks);
        if (!title && heading) name = titleFromMarkdown(markdown);
        const doc = markdownToDocument(markdown);
        body = heading && !title ? doc : withTitle(doc, name);
      }
      return saveDocument(session, { ...latest, title: name, body: withChildLinks(body, children) });
    }),
  );
}

/** 把目录树里的子页面补进父页正文 */
export async function syncSubpages(session, id) {
  return serial(id, () =>
    withRetry(async () => {
      const page = await loadDocument(session, id);
      const children = await childPages(session, id);
      const body = withChildLinks(page.body, children);
      if (body !== page.body) await saveDocument(session, { ...page, body });
      return { id: page.id, title: page.title, updated: body !== page.body, children };
    }),
  );
}
