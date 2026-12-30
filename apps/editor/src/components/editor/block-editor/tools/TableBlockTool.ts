import Table from "@editorjs/table";
import type { API, BlockAPI } from "@editorjs/editorjs";
import { t } from "@/i18n";
import {
  equalWidths,
  fitWidths,
  gridTemplate,
  insertWidth,
  normalizeWidths,
  removeWidth,
  resizePair,
  roundWidths,
} from "@/lib/document/tableWidths";
import { isMobileViewport, MOBILE_QUERY } from "@/lib/mobile";

type TableData = {
  withHeadings?: boolean;
  stretched?: boolean;
  content?: string[][];
  widths?: number[];
};

type TableInner = {
  wrapper: HTMLElement | null;
  numberOfColumns: number;
  addColumn: (index?: number, focus?: boolean) => void;
  deleteColumn: (index: number) => void;
};

type TableTool = {
  api: API;
  readOnly: boolean;
  data: TableData;
  table: TableInner | null;
  block: BlockAPI;
  render(): HTMLElement;
  save(): TableData;
  destroy(): void;
  onPaste(event: CustomEvent): void;
};

const Base = Table as unknown as {
  new (options: { data: TableData; config?: unknown; api: API; readOnly: boolean; block: BlockAPI }): TableTool;
};

const MIN_PX = 56;

/** 在官方表格上加列宽拖拽。宽度写进块数据，随文章一起保存。 */
export class TableBlockTool extends Base {
  private widths: number[] | null;
  private observer: MutationObserver | null = null;
  private mobileQuery: MediaQueryList | null = null;
  private syncing = false;
  private drag: { pointerId: number; index: number; startX: number; start: number[]; tableWidth: number; min: number } | null = null;

  constructor(options: { data: TableData; config?: unknown; api: API; readOnly: boolean; block: BlockAPI }) {
    super(options);
    const columns = Math.max(0, ...(options.data?.content ?? []).map((row) => row.length));
    this.widths = normalizeWidths(options.data?.widths, columns || (options.data?.widths?.length ?? 0));
  }

  render() {
    const view = super.render();
    this.bind();
    return view;
  }

  save() {
    const saved = super.save();
    const columns = Math.max(0, ...(saved.content ?? []).map((row) => row.length));
    if (!this.widths || columns <= 0) {
      return saved;
    }
    this.widths = roundWidths(fitWidths(this.widths, columns));
    return { ...saved, widths: this.widths };
  }

  onPaste(event: CustomEvent) {
    const pasted = event.detail?.data;
    const columns = pasted instanceof Element ? pasted.querySelector("tr")?.querySelectorAll("th, td").length ?? 0 : 0;
    this.widths = pasted instanceof Element ? readTableWidths(pasted, columns) : null;
    super.onPaste(event);
    this.bind();
  }

  destroy() {
    this.stopDrag();
    this.observer?.disconnect();
    this.observer = null;
    this.mobileQuery?.removeEventListener("change", this.onViewportChange);
    this.mobileQuery = null;
    this.table?.wrapper?.removeEventListener("mousemove", this.alignColumnMenu);
    super.destroy();
  }

  private bind() {
    const root = this.table?.wrapper;
    const grid = root?.querySelector(".tc-table");
    if (!(root instanceof HTMLElement) || !(grid instanceof HTMLElement)) {
      return;
    }
    this.hookColumns();
    this.observer?.disconnect();
    this.observer = new MutationObserver(() => this.syncView());
    this.observer.observe(grid, { childList: true, subtree: true });
    root.removeEventListener("mousemove", this.alignColumnMenu);
    root.addEventListener("mousemove", this.alignColumnMenu);
    this.watchViewport();
    this.syncView();
  }

  private watchViewport() {
    if (this.mobileQuery) {
      return;
    }
    this.mobileQuery = window.matchMedia(MOBILE_QUERY);
    this.mobileQuery.addEventListener("change", this.onViewportChange);
  }

  private onViewportChange = () => {
    if (isMobileViewport()) {
      this.stopDrag();
    }
    this.syncView();
  };

  private hookColumns() {
    const inner = this.table;
    if (!inner || this.readOnly || (inner as TableInner & { widthsHooked?: boolean }).widthsHooked) {
      return;
    }
    (inner as TableInner & { widthsHooked?: boolean }).widthsHooked = true;
    const add = inner.addColumn.bind(inner);
    inner.addColumn = (index = -1, focus = false) => {
      const before = inner.numberOfColumns;
      add(index, focus);
      if (this.widths && inner.numberOfColumns !== before) {
        const at = index > 0 && index <= before ? index - 1 : before;
        this.widths = insertWidth(this.widths, at);
      }
      this.syncView();
    };
    const remove = inner.deleteColumn.bind(inner);
    inner.deleteColumn = (index: number) => {
      remove(index);
      if (this.widths) {
        this.widths = removeWidth(this.widths, index - 1);
      }
      this.syncView();
    };
  }

  private syncView() {
    if (this.syncing || this.drag) {
      return;
    }
    const root = this.table?.wrapper;
    const grid = root?.querySelector(".tc-table");
    if (!(grid instanceof HTMLElement)) {
      return;
    }
    this.syncing = true;
    try {
      const columns = grid.querySelector(".tc-row")?.querySelectorAll(".tc-cell").length ?? 0;
      if (this.widths && columns > 0 && this.widths.length !== columns) {
        this.widths = fitWidths(this.widths, columns);
      }
      const template = this.widths && this.widths.length === columns ? gridTemplate(this.widths) : "";
      grid.querySelectorAll<HTMLElement>(".tc-row").forEach((row) => {
        if (template) {
          row.style.setProperty("--tc-cols", template);
        } else {
          row.style.removeProperty("--tc-cols");
        }
      });
      this.placeHandles(grid, columns);
    } finally {
      this.syncing = false;
    }
  }

  private placeHandles(grid: HTMLElement, columns: number) {
    const row = grid.querySelector(".tc-row");
    if (!(row instanceof HTMLElement)) {
      return;
    }
    const handles = [...row.querySelectorAll<HTMLButtonElement>(".tc-col-resize")];
    if (this.readOnly || columns < 2 || isMobileViewport()) {
      handles.forEach((handle) => handle.remove());
      return;
    }
    if (handles.length !== columns - 1) {
      handles.forEach((handle) => handle.remove());
      for (let index = 0; index < columns - 1; index += 1) {
        const handle = document.createElement("button");
        handle.type = "button";
        handle.className = "tc-col-resize";
        handle.dataset.index = String(index);
        handle.tabIndex = -1;
        handle.setAttribute("aria-label", t("editorJs.resizeColumn"));
        handle.addEventListener("pointerdown", (event) => this.beginResize(event, index));
        row.appendChild(handle);
      }
    }
    this.moveHandles(grid, row, columns);
  }

  private moveHandles(grid: HTMLElement, row: HTMLElement, columns: number) {
    const widths = this.widths && this.widths.length === columns ? this.widths : equalWidths(columns);
    // 手柄挂在首行里。用 scrollHeight 会把手柄自己的旧高度算进去，列宽恢复后表格就留下一条竖向滚动条。
    const height = `${tableBodyHeight(grid)}px`;
    let acc = 0;
    row.querySelectorAll<HTMLButtonElement>(".tc-col-resize").forEach((handle, index) => {
      acc += widths[index] ?? 0;
      handle.style.left = `${acc}%`;
      handle.style.height = height;
    });
  }

  private beginResize(event: PointerEvent, index: number) {
    if (this.readOnly || event.button !== 0 || isMobileViewport()) {
      return;
    }
    const grid = this.table?.wrapper?.querySelector(".tc-table");
    if (!(grid instanceof HTMLElement)) {
      return;
    }
    const columns = grid.querySelector(".tc-row")?.querySelectorAll(".tc-cell").length ?? 0;
    if (columns < 2) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    const tableWidth = grid.getBoundingClientRect().width || 1;
    const min = Math.min(100 / columns - 0.5, Math.max(6, (MIN_PX / tableWidth) * 100));
    this.widths = this.widths && this.widths.length === columns ? this.widths : equalWidths(columns);
    this.drag = {
      pointerId: event.pointerId,
      index,
      startX: event.clientX,
      start: this.widths.slice(),
      tableWidth,
      min,
    };
    document.documentElement.classList.add("is-table-col-resizing");
    document.addEventListener("pointermove", this.onResizeMove);
    document.addEventListener("pointerup", this.onResizeEnd);
    document.addEventListener("pointercancel", this.onResizeEnd);
  }

  private onResizeMove = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    const delta = ((event.clientX - drag.startX) / drag.tableWidth) * 100;
    this.widths = resizePair(drag.start, drag.index, delta, drag.min);
    this.paintWidths();
  };

  private onResizeEnd = (event: PointerEvent) => {
    const drag = this.drag;
    if (!drag || event.pointerId !== drag.pointerId) {
      return;
    }
    this.stopDrag();
    if (this.widths) {
      this.widths = roundWidths(this.widths);
      this.paintWidths();
    }
    this.block.dispatchChange();
  };

  private paintWidths() {
    const grid = this.table?.wrapper?.querySelector(".tc-table");
    const row = grid?.querySelector(".tc-row");
    if (!(grid instanceof HTMLElement) || !(row instanceof HTMLElement) || !this.widths) {
      return;
    }
    const template = gridTemplate(this.widths);
    grid.querySelectorAll<HTMLElement>(".tc-row").forEach((item) => item.style.setProperty("--tc-cols", template));
    this.moveHandles(grid, row, this.widths.length);
  }

  private stopDrag() {
    if (!this.drag) {
      return;
    }
    this.drag = null;
    document.documentElement.classList.remove("is-table-col-resizing");
    document.removeEventListener("pointermove", this.onResizeMove);
    document.removeEventListener("pointerup", this.onResizeEnd);
    document.removeEventListener("pointercancel", this.onResizeEnd);
  }

  /** 列宽改过之后，列菜单不能再按均分位置摆。 */
  private alignColumnMenu = (event: MouseEvent) => {
    if (!this.widths) {
      return;
    }
    const root = this.table?.wrapper;
    const cell = event.target instanceof Element ? event.target.closest(".tc-cell") : null;
    const toolbox = root?.querySelector<HTMLElement>(".tc-toolbox--column");
    if (!(root instanceof HTMLElement) || !(cell instanceof HTMLElement) || !toolbox || !root.contains(cell)) {
      return;
    }
    const wrap = root.getBoundingClientRect();
    const box = cell.getBoundingClientRect();
    toolbox.style.left = `${box.left + box.width / 2 - wrap.left}px`;
  };
}

/** 表格内容高度只按各行本身计算，不含列宽手柄撑出来的滚动区域。 */
function tableBodyHeight(grid: HTMLElement): number {
  return [...grid.querySelectorAll<HTMLElement>(":scope > .tc-row")].reduce((sum, item) => sum + item.offsetHeight, 0);
}

function readTableWidths(table: Element, columns: number): number[] | null {
  const cols = [...table.querySelectorAll(":scope > colgroup > col")];
  const values = cols.map((col) => {
    const raw = col.getAttribute("width") || (col instanceof HTMLElement ? col.style.width : "");
    const match = /^([\d.]+)%$/.exec(raw.trim());
    return match ? Number(match[1]) : NaN;
  });
  return normalizeWidths(values, columns);
}
