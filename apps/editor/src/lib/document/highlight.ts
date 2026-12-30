import hljs from "highlight.js/lib/core";
import type { LanguageFn } from "highlight.js";
import { setGrammarEngine } from "./codeLint";
import bash from "highlight.js/lib/languages/bash";
import c from "highlight.js/lib/languages/c";
import cpp from "highlight.js/lib/languages/cpp";
import csharp from "highlight.js/lib/languages/csharp";
import css from "highlight.js/lib/languages/css";
import go from "highlight.js/lib/languages/go";
import ini from "highlight.js/lib/languages/ini";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import kotlin from "highlight.js/lib/languages/kotlin";
import less from "highlight.js/lib/languages/less";
import php from "highlight.js/lib/languages/php";
import python from "highlight.js/lib/languages/python";
import ruby from "highlight.js/lib/languages/ruby";
import rust from "highlight.js/lib/languages/rust";
import scss from "highlight.js/lib/languages/scss";
import sql from "highlight.js/lib/languages/sql";
import swift from "highlight.js/lib/languages/swift";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import "highlight.js/styles/github.css";

const LANGUAGES = {
  bash,
  c,
  cpp,
  csharp,
  css,
  go,
  ini,
  java,
  javascript,
  json,
  kotlin,
  less,
  php,
  python,
  ruby,
  rust,
  scss,
  sql,
  swift,
  typescript,
  xml,
  yaml,
};

for (const [name, language] of Object.entries(LANGUAGES)) {
  hljs.registerLanguage(name, language);
}

hljs.registerLanguage("html", xml);
hljs.registerLanguage("js", javascript);
hljs.registerLanguage("jsx", javascript);
hljs.registerLanguage("ts", typescript);
hljs.registerLanguage("tsx", typescript);
hljs.registerLanguage("flow", typescript);
hljs.registerLanguage("py", python);
hljs.registerLanguage("sh", bash);
hljs.registerLanguage("shell", bash);
hljs.registerLanguage("yml", yaml);

/** Vue 单文件：模板走 HTML，script / style 按 lang 切到对应语言。 */
const vue: LanguageFn = (api) => {
  const markup = xml(api);
  return {
    ...markup,
    name: "Vue",
    aliases: ["vue"],
    contains: [
      {
        className: "template-variable",
        begin: /\{\{/,
        end: /\}\}/,
        subLanguage: "javascript",
        excludeBegin: true,
        excludeEnd: true,
      },
      {
        className: "tag",
        begin: /<script(?=[^>]*\blang\s*=\s*(['"]?)tsx?\1)(?=\s|>)/i,
        end: />/,
        starts: {
          end: /<\/script>/i,
          returnEnd: true,
          subLanguage: "typescript",
        },
      },
      {
        className: "tag",
        begin: /<style(?=[^>]*\blang\s*=\s*(['"]?)scss\1)(?=\s|>)/i,
        end: />/,
        starts: {
          end: /<\/style>/i,
          returnEnd: true,
          subLanguage: "scss",
        },
      },
      {
        className: "tag",
        begin: /<style(?=[^>]*\blang\s*=\s*(['"]?)less\1)(?=\s|>)/i,
        end: />/,
        starts: {
          end: /<\/style>/i,
          returnEnd: true,
          subLanguage: "less",
        },
      },
      ...(markup.contains ?? []),
    ],
  };
};

hljs.registerLanguage("vue", vue);

setGrammarEngine(hljs);

/** 返回已转义的 HTML */
export function highlightCode(source: string, language?: string): string {
  if (language && hljs.getLanguage(language)) {
    return hljs.highlight(source, { language, ignoreIllegals: true }).value;
  }
  return hljs.highlightAuto(source).value;
}

/** 整段高亮后再按行切开，跨行注释和 Vue 的 script 才能对上。 */
export function highlightLines(source: string, language?: string): string[] {
  return splitHighlightedLines(highlightCode(source, language));
}

/** highlight.js 只包 span。换行时先合上已打开的标签，下一行再打开。 */
export function splitHighlightedLines(html: string): string[] {
  const lines: string[] = [];
  const open: string[] = [];
  let current = "";
  const tagRe = /<\/?span\b[^>]*>/g;
  let last = 0;
  let match: RegExpExecArray | null;

  const pushText = (text: string) => {
    const parts = text.split("\n");
    current += parts[0];
    for (let index = 1; index < parts.length; index += 1) {
      for (let depth = open.length - 1; depth >= 0; depth -= 1) {
        current += "</span>";
      }
      lines.push(current);
      current = open.join("");
      current += parts[index];
    }
  };

  while ((match = tagRe.exec(html))) {
    pushText(html.slice(last, match.index));
    const tag = match[0];
    current += tag;
    if (tag.startsWith("</")) {
      open.pop();
    } else {
      open.push(tag);
    }
    last = match.index + tag.length;
  }
  pushText(html.slice(last));
  lines.push(current);
  return lines;
}
