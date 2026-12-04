/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_GATEWAY_BASE_URL: string;
  readonly VITE_APP_VERSION: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "nspell" {
  type SpellChecker = { correct(word: string): boolean };
  function nspell(aff: string, dic: string): SpellChecker;
  export default nspell;
}

declare module "virtual:en-spell" {
  export const aff: string;
  export const dic: string;
}

declare module "mammoth/mammoth.browser.js" {
  const mammoth: typeof import("mammoth");
  export default mammoth;
}

declare module "pdfmake/build/pdfmake" {
  const pdfMake: {
    createPdf: (...args: unknown[]) => { getBuffer: (callback: (buffer: Uint8Array) => void) => void };
  };
  export default pdfMake;
}
