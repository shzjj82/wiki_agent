/**
 * 按标题和正文检索文章。给 MCP 用，不依赖浏览器里的检索缓存。
 */

const STOP = new Set([
  "的", "了", "是", "在", "和", "与", "或", "我", "你", "吗", "呢", "吧", "啊", "请", "什么", "怎么", "如何", "哪些",
  "一个", "这个", "那个", "the", "a", "an", "of", "to", "and", "or", "is", "what", "how", "for",
]);

function termsOf(query) {
  const parts = query
    .trim()
    .toLocaleLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((part) => part && !STOP.has(part));
  const terms = [];
  for (const part of parts) {
    terms.push(part);
    if (/[\u4e00-\u9fff]/.test(part) && part.length > 2) {
      for (let i = 0; i < part.length - 1 && terms.length < 24; i += 1) {
        const gram = part.slice(i, i + 2);
        if (!STOP.has(gram)) terms.push(gram);
      }
    }
  }
  return [...new Set(terms)].slice(0, 24);
}

function snippetAt(text, index, length) {
  const start = Math.max(0, index - 40);
  const end = Math.min(text.length, index + length + 80);
  return `${start > 0 ? "…" : ""}${text.slice(start, end).trim()}${end < text.length ? "…" : ""}`;
}

/** 整句或关键词都能查：先匹配原句，再按词和中文二字打分 */
export function searchArticles(docs, query, limit = 8) {
  const phrase = String(query ?? "").trim();
  if (!phrase) return [];
  const needle = phrase.toLocaleLowerCase();
  const terms = termsOf(phrase);
  const scored = [];
  for (const doc of docs) {
    const title = String(doc.title ?? "");
    const markdown = String(doc.markdown ?? "");
    const titleLower = title.toLocaleLowerCase();
    const bodyLower = markdown.toLocaleLowerCase();
    let score = 0;
    if (titleLower.includes(needle)) score += 100;
    if (bodyLower.includes(needle)) score += 50;
    let matched = 0;
    for (const term of terms) {
      if (titleLower.includes(term)) {
        score += 8;
        matched += 1;
      } else if (bodyLower.includes(term)) {
        score += 1;
        matched += 1;
      }
    }
    if (score <= 0) continue;
    const phraseAt = bodyLower.indexOf(needle);
    const term = terms.find((item) => bodyLower.includes(item));
    const at = phraseAt >= 0 ? phraseAt : term ? bodyLower.indexOf(term) : -1;
    const length = phraseAt >= 0 ? needle.length : term?.length ?? 0;
    scored.push({
      id: doc.id,
      title,
      snippet: at >= 0 ? snippetAt(markdown, at, length) : title,
      parentId: doc.parentId ?? null,
      score,
      matched,
      updatedAt: String(doc.updatedAt ?? ""),
    });
  }
  scored.sort((a, b) => b.score - a.score || b.matched - a.matched || b.updatedAt.localeCompare(a.updatedAt));
  return scored.slice(0, limit).map(({ score, matched, updatedAt, ...hit }) => hit);
}
