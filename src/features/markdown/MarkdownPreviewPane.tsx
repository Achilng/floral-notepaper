import { memo } from "react";
import type { ComponentProps, RefObject } from "react";
import { useTranslation } from "react-i18next";
import { MarkdownPreviewLazy } from "./MarkdownPreviewLazy";

interface MarkdownPreviewPaneProps extends ComponentProps<typeof MarkdownPreviewLazy> {
  split: boolean;
  scrollRef: RefObject<HTMLDivElement | null>;
  onScroll: () => void;
}

export const MarkdownPreviewPane = memo(function MarkdownPreviewPane({
  split,
  scrollRef,
  onScroll,
  ...preview
}: MarkdownPreviewPaneProps) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-col min-h-0 min-w-0 flex-1">
      {split && (
        <div className="h-9 flex items-center px-4 pt-1 shrink-0">
          <span className="text-[10px] text-ink-ghost/60 font-mono tracking-widest uppercase">
            {t("main.editor.previewLabel", { defaultValue: "Preview" })}
          </span>
        </div>
      )}
      <div
        ref={scrollRef}
        onScroll={onScroll}
        className={`min-w-0 flex-1 overflow-y-auto px-6 pb-6 ${split ? "pt-1" : "pt-3"}`}
      >
        <MarkdownPreviewLazy {...preview} />
      </div>
    </div>
  );
});
