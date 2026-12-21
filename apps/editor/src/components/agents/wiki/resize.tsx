import type { PointerEvent as ReactPointerEvent } from "react";
import type { ResizeCorner } from "./frame";

const RESIZE_POS: Record<ResizeCorner, string> = {
  nw: "top-0 left-0 cursor-nwse-resize",
  ne: "top-0 right-0 cursor-nesw-resize",
  sw: "bottom-0 left-0 cursor-nesw-resize",
  se: "bottom-0 right-0 cursor-nwse-resize",
};

export function ResizeHandle({
  corner,
  label,
  onPointerDown,
}: {
  corner: ResizeCorner;
  label: string;
  onPointerDown: (event: ReactPointerEvent<HTMLButtonElement>) => void;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      className={`absolute z-20 size-4 bg-transparent ${RESIZE_POS[corner]}`}
      onPointerDown={onPointerDown}
    />
  );
}
