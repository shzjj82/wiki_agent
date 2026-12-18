/** 和顶栏撤销/重做同一套：深色底、功能名、下面一行快捷提示。 */
export function bindToolHint(host: HTMLElement, label: string, shortcut?: string) {
  host.setAttribute("aria-label", shortcut ? `${label} ${shortcut}` : label);
  host.removeAttribute("title");
  const show = () => placeHint(host, label, shortcut);
  const hide = () => document.querySelector(".ce-tool-hint")?.remove();
  host.addEventListener("mouseenter", show);
  host.addEventListener("focus", show);
  host.addEventListener("mouseleave", hide);
  host.addEventListener("blur", hide);
  host.addEventListener("click", hide);
}

function placeHint(host: HTMLElement, label: string, shortcut?: string) {
  document.querySelector(".ce-tool-hint")?.remove();
  const hint = document.createElement("div");
  hint.className = "ce-tool-hint";
  hint.setAttribute("role", "tooltip");
  const name = document.createElement("div");
  name.textContent = label;
  hint.append(name);
  if (shortcut) {
    const extra = document.createElement("div");
    extra.className = "ce-tool-hint__shortcut";
    extra.textContent = shortcut;
    hint.append(extra);
  }
  document.body.append(hint);
  const box = host.getBoundingClientRect();
  const width = hint.offsetWidth;
  const left = Math.min(window.innerWidth - width - 8, Math.max(8, box.left + box.width / 2 - width / 2));
  hint.style.left = `${Math.round(left)}px`;
  hint.style.top = `${Math.round(box.bottom + 6)}px`;
}
