import { invoke } from "@tauri-apps/api/core";
import { t } from "i18next";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { MarkdownPreview } from "../markdown/MarkdownPreview";
import { noteExportFileName } from "./api";
import "./pdf.css";

interface PdfNote {
  title: string;
  content: string;
}

interface PdfOptions {
  fontSize?: number;
  renderHtml?: boolean;
  imageBaseDir?: string;
}

async function waitForPrintAssets(host: HTMLElement) {
  // Measure at the printed width so Chromium requests any fonts used by KaTeX.
  host.getBoundingClientRect();
  const images = Array.from(host.querySelectorAll("img"), (image) => {
    image.loading = "eager";
    return image.decode();
  });
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      Promise.allSettled([document.fonts.ready, ...images]),
      new Promise((resolve) => {
        timeout = setTimeout(resolve, 10_000);
      }),
    ]);
  } finally {
    clearTimeout(timeout);
  }
}

export async function exportNotePdf(note: PdfNote, options: PdfOptions): Promise<boolean> {
  const host = document.createElement("article");
  host.className = "note-pdf-document";
  host.setAttribute("aria-hidden", "true");
  host.inert = true;
  document.body.append(host);
  const root = createRoot(host);

  try {
    flushSync(() => {
      root.render(
        <>
          <h1 className="note-pdf-title">{note.title.trim() || t("common.untitledNote")}</h1>
          {note.content.trim() && <MarkdownPreview content={note.content} {...options} />}
        </>,
      );
    });
    if (!host.firstElementChild) throw new Error("Could not render the note");
    await waitForPrintAssets(host);

    for (const formula of host.querySelectorAll<HTMLElement>(".katex-display > .katex")) {
      if (formula.scrollWidth > formula.clientWidth) {
        formula.style.fontSize = `${(1.1 * formula.clientWidth) / formula.scrollWidth}em`;
      }
    }

    return await invoke<boolean>("notes_export_pdf", {
      fileName: noteExportFileName(note.title, "pdf"),
    });
  } finally {
    root.unmount();
    host.remove();
  }
}
