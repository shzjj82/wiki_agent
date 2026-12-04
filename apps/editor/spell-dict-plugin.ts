import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";

const dictionaryDir = path.dirname(fileURLToPath(import.meta.resolve("dictionary-en")));

/** 把英文词典打进浏览器包。dictionary-en 自己用 Node 的 fs，页面里读不到。 */
export function spellDictPlugin(): Plugin {
  const aff = fs.readFileSync(path.join(dictionaryDir, "index.aff"), "utf8");
  const dic = fs.readFileSync(path.join(dictionaryDir, "index.dic"), "utf8");
  return {
    name: "en-spell-dict",
    resolveId(id) {
      if (id === "virtual:en-spell") {
        return "\0virtual:en-spell";
      }
    },
    load(id) {
      if (id !== "\0virtual:en-spell") {
        return;
      }
      return `export const aff = ${JSON.stringify(aff)};\nexport const dic = ${JSON.stringify(dic)};\n`;
    },
  };
}
