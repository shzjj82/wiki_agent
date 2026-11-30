import type { BlockAPI, BlockTool, BlockToolConstructorOptions } from "@editorjs/editorjs";
import { appLocale, t } from "@/i18n";
import {
  elixirFromOutline,
  normalizeMindMap,
  outlineFromElixir,
  persistMindMap,
  type MindMapData,
} from "@/lib/document/mindmap";
import { lucideSvg } from "@/lib/lucideSvg";
import { menuIcons } from "../menuIcons";

type MindElixirApp = import("mind-elixir").default;
type OutlinerApp = import("mind-elixir").Outliner;
type ViewMode = "map" | "outline";

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  return node;
}

let mindElixirReady: Promise<typeof import("mind-elixir")> | null = null;

function loadMindElixir() {
  mindElixirReady ??= Promise.all([import("mind-elixir"), import("mind-elixir/style.css")]).then(([mod]) => mod);
  return mindElixirReady;
}

/** 正文里的思维导图：从左往右长，节点旁加号加点，滚轮不挪画布。 */
export class MindMapTool implements BlockTool {
  static get toolbox() {
    return {
      title: "Mind map · map",
      icon: menuIcons.mindmap,
    };
  }

  static get isReadOnlySupported() {
    return true;
  }

  static get enableLineBreaks() {
    return true;
  }

  static get conversionConfig() {
    return {
      export: (data: MindMapData) => outlineFromElixir(normalizeMindMap(data, "")),
      import: (text: string) =>
        elixirFromOutline(
          String(text ?? "")
            .replace(/<br\s*\/?>/gi, "\n")
            .replace(/<[^>]+>/g, ""),
        ),
    };
  }

  private block?: BlockAPI;
  private readOnly: boolean;
  private data: MindMapData;
  private mode: ViewMode = "map";
  private wrapper = document.createElement("div");
  private mapHost = el("div", "cdx-mindmap__map");
  private outlineHost = el("div", "cdx-mindmap__outline");
  private mind: MindElixirApp | null = null;
  private outliner: OutlinerApp | null = null;
  private boot: Promise<void> | null = null;
  private observer: MutationObserver | null = null;
  private fitTimer = 0;

  constructor({ data, readOnly, block }: BlockToolConstructorOptions<MindMapData>) {
    this.block = block;
    this.readOnly = Boolean(readOnly);
    this.data = normalizeMindMap(data, t("blockEditor.mindmapRoot"));
    this.mapHost.addEventListener("click", (event) => this.onMapClick(event));
    this.mapHost.addEventListener("dblclick", (event) => this.onMapDblClick(event));
    this.mapHost.addEventListener("pointerdown", (event) => this.onMapPointerDown(event), true);
  }

  render() {
    this.paint();
    void this.mountMap();
    return this.wrapper;
  }

  save(): MindMapData {
    this.pull();
    return persistMindMap(this.data);
  }

  destroy() {
    window.clearTimeout(this.fitTimer);
    this.observer?.disconnect();
    this.observer = null;
    this.outliner?.destroy();
    this.outliner = null;
    this.mind?.destroy();
    this.mind = null;
    this.wrapper.replaceChildren();
  }

  private pull() {
    if (this.mind) {
      this.data = persistMindMap(this.mind.getData());
    }
  }

  private notify() {
    this.pull();
    this.block?.dispatchChange?.();
  }

  private fit() {
    window.clearTimeout(this.fitTimer);
    this.fitTimer = window.setTimeout(() => {
      this.mind?.scaleFit();
      this.mind?.toCenter();
    }, 40);
  }

  private paint() {
    this.wrapper.className = this.mode === "outline" ? "cdx-mindmap is-outline" : "cdx-mindmap";
    this.wrapper.contentEditable = "false";
    this.wrapper.replaceChildren();
    this.wrapper.addEventListener("keydown", (event) => event.stopPropagation());
    this.wrapper.addEventListener("keyup", (event) => event.stopPropagation());

    const bar = el("div", "cdx-mindmap__bar");
    bar.append(this.modeButton("map", t("blockEditor.mindmapMap")), this.modeButton("outline", t("blockEditor.mindmapOutline")));
    if (!this.readOnly && this.mode === "map") {
      const hint = el("span", "cdx-mindmap__hint");
      hint.textContent = t("blockEditor.mindmapHint");
      bar.append(hint);
    }
    this.wrapper.append(bar, this.mapHost, this.outlineHost);
  }

  private modeButton(mode: ViewMode, label: string) {
    const button = el("button", this.mode === mode ? "cdx-mindmap__tab is-on" : "cdx-mindmap__tab");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      if (this.mode === mode) {
        return;
      }
      this.mode = mode;
      this.wrapper.classList.toggle("is-outline", mode === "outline");
      button.blur();
      this.wrapper.querySelectorAll(".cdx-mindmap__tab").forEach((tab) => {
        tab.classList.toggle("is-on", tab === button);
      });
      if (mode === "outline") {
        void this.mountOutline();
      } else {
        this.fit();
      }
    });
    return button;
  }

  private mountMap() {
    this.boot ??= this.bootMap();
    return this.boot;
  }

  private async bootMap() {
    const { default: MindElixir, Outliner } = await loadMindElixir();
    const { zh_CN, en } = await import("mind-elixir/i18n");
    this.mind = new MindElixir({
      el: this.mapHost,
      direction: MindElixir.RIGHT,
      alignment: "root",
      compact: true,
      editable: !this.readOnly,
      toolBar: !this.readOnly,
      keypress: !this.readOnly,
      allowUndo: !this.readOnly,
      overflowHidden: true,
      scaleMin: 0.45,
      scaleMax: 1.6,
      handleWheel: () => undefined,
      newTopicName: t("blockEditor.mindmapNew"),
      before: {
        moveNodesIn: () => false,
        moveNodesBefore: () => false,
        moveNodesAfter: () => false,
      },
      contextMenu: this.readOnly
        ? false
        : {
            locale: appLocale() === "en" ? en : zh_CN,
            focus: false,
            link: false,
          },
      theme: {
        name: "wiki-agent",
        type: "light",
        palette: ["#191919", "#5b5b5b", "#3d5a80", "#2a9d8f", "#e07a5f", "#6d597a"],
        cssVar: {
          "--root-bgcolor": "#191919",
          "--root-color": "#ffffff",
          "--root-border-color": "#191919",
          "--root-radius": "10px",
          "--selected": "#191919",
          "--color": "#191919",
          "--bgcolor": "#fafafa",
          "--main-color": "#191919",
          "--main-bgcolor": "#ffffff",
          "--main-radius": "8px",
          "--topic-padding": "6px 10px",
          "--node-gap-x": "44px",
          "--node-gap-y": "8px",
          "--main-gap-x": "52px",
          "--main-gap-y": "10px",
        },
      },
    });
    await this.mind.init(this.data);
    this.mind.container.tabIndex = -1;
    this.mind.bus.addListener("operation", (operation) => {
      requestAnimationFrame(() => this.paintAddButtons());
      this.notify();
      if (operation.name === "addChild" || operation.name === "insertSibling" || operation.name === "removeNodes") {
        this.fit();
      }
    });
    this.mind.bus.addListener("selectNodes", () => {
      this.mind?.container.focus({ preventScroll: true });
    });
    this.observer = new MutationObserver(() => this.paintAddButtons());
    this.observer.observe(this.mapHost, { childList: true, subtree: true });
    this.paintAddButtons();
    requestAnimationFrame(() => {
      this.fit();
      this.paintAddButtons();
    });
    if (this.mode === "outline") {
      this.outliner = new Outliner({
        el: this.outlineHost,
        mei: this.mind,
        readonly: this.readOnly,
        onChange: () => this.notify(),
      });
    }
  }

  private async mountOutline() {
    await this.mountMap();
    if (this.outliner || !this.mind) {
      return;
    }
    const { Outliner } = await loadMindElixir();
    this.outliner = new Outliner({
      el: this.outlineHost,
      mei: this.mind,
      readonly: this.readOnly,
      onChange: () => this.notify(),
    });
  }

  private paintAddButtons() {
    if (this.readOnly || !this.mind) {
      return;
    }
    this.mapHost.querySelectorAll(".me-parent, .me-root").forEach((parent) => {
      if (parent.querySelector(":scope > .cdx-mindmap-rail")) {
        return;
      }
      const rail = el("div", "cdx-mindmap-rail");
      const add = el("button", "cdx-mindmap-add");
      add.type = "button";
      add.title = t("blockEditor.mindmapAddChild");
      add.innerHTML = lucideSvg("plus", 14);
      rail.append(add);
      parent.append(rail);
    });
  }

  /** 节点本身不进入拖拽；空白处仍可平移画布。 */
  private onMapPointerDown(event: PointerEvent) {
    if (this.readOnly || !this.mind || this.mind.spacePressed || event.button !== 0) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (!target || target.closest(".cdx-mindmap-add, #input-box")) {
      return;
    }
    const topic = target.closest<HTMLElement>(".me-tpc");
    if (!topic) {
      return;
    }
    this.mind.selectNode(topic as never);
    event.stopPropagation();
  }

  private onMapDblClick(event: MouseEvent) {
    if (this.readOnly || !this.mind) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(".cdx-mindmap-add")) {
      return;
    }
    const topic = target?.closest<HTMLElement>(".me-tpc");
    if (!topic) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    void this.mind.beginEdit(topic as never);
  }

  private onMapClick(event: Event) {
    if (this.readOnly || !this.mind) {
      return;
    }
    const target = event.target instanceof Element ? event.target : null;
    const add = target?.closest(".cdx-mindmap-add");
    if (!add) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const topic = add.closest(".me-parent, .me-root")?.querySelector<HTMLElement>(":scope > .me-tpc");
    if (!topic) {
      return;
    }
    void this.mind.addChild(topic as never).then(() => {
      requestAnimationFrame(() => {
        this.paintAddButtons();
        this.fit();
      });
    });
  }
}
