import { useEffect, useMemo } from "react";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { getSourceHeadings, normalizeMarkdownSource, type OutlineDocument } from "./outline";
import { htmlPlugins, remarkPlugins } from "./markdownPlugins";

function createOutlineProcessor(renderHtml: boolean) {
  return unified()
    .use(remarkParse)
    .use(remarkPlugins)
    .use(remarkRehype, { allowDangerousHtml: renderHtml })
    .use(renderHtml ? htmlPlugins : [])
    .freeze();
}

const processors = { markdown: createOutlineProcessor(false), html: createOutlineProcessor(true) };

export default function MarkdownSourceOutline({
  content,
  renderHtml,
  onChange,
}: {
  content: string;
  renderHtml: boolean;
  onChange: (outline: OutlineDocument) => void;
}) {
  const outline = useMemo(() => {
    const source = normalizeMarkdownSource(content);
    const processor = renderHtml ? processors.html : processors.markdown;
    const tree = processor.runSync(processor.parse(source), source);
    return { source, headings: getSourceHeadings(tree, source) };
  }, [content, renderHtml]);

  useEffect(() => onChange(outline), [outline, onChange]);
  return null;
}
