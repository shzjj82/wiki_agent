import type { ReactNode } from "react";
import { BookOpen, FileText, Search } from "lucide-react";
import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";

export type SpotlightCommandItem = {
  id: string;
  kind: "action" | "title" | "content";
  title: ReactNode;
  subtitle?: ReactNode;
  icon?: "search" | "book";
};

function ActionIcon({ icon }: { icon?: SpotlightCommandItem["icon"] }) {
  if (icon === "book") {
    return <BookOpen size={22} />;
  }
  return <Search size={22} />;
}

type Props = {
  items: SpotlightCommandItem[];
  active: number;
  loading?: boolean;
  onActiveChange: (index: number) => void;
  onSelect: (item: SpotlightCommandItem) => void;
};

const GROUP_LABEL = {
  action: "spotlight.commands",
  title: "spotlight.titleMatches",
  content: "spotlight.contentMatches",
} as const;

export function SpotlightCommandList({ items, active, loading, onActiveChange, onSelect }: Props) {
  const { t } = useTranslation();
  return (
    <>
      <ul className="spotlight-list ws-scroll" role="listbox">
        {items.length === 0 ? (
          <li className="spotlight-empty">
            {loading ? t("spotlight.searchingPages") : t("spotlight.noMatchingCommandsOrPages")}
          </li>
        ) : (
          items.map((item, index) => (
            <li key={`${item.kind}:${item.id}`}>
              {index === 0 || items[index - 1].kind !== item.kind ? (
                <p className="spotlight-group">{t(GROUP_LABEL[item.kind])}</p>
              ) : null}
              <button
                type="button"
                role="option"
                aria-selected={index === active}
                className={cn("spotlight-item", item.kind !== "action" && "is-page", index === active && "is-active")}
                onMouseEnter={() => onActiveChange(index)}
                onClick={() => onSelect(item)}
              >
                <span className="spotlight-item-icon" aria-hidden>
                  {item.kind === "action" ? <ActionIcon icon={item.icon} /> : <FileText size={18} />}
                </span>
                <span className="spotlight-item-copy">
                  <span className="spotlight-item-title">{item.title}</span>
                  {item.subtitle ? <span className="spotlight-item-sub">{item.subtitle}</span> : null}
                </span>
              </button>
            </li>
          ))
        )}
      </ul>
      <p className="spotlight-foot">{t("spotlight.keyboardHint")}</p>
    </>
  );
}
