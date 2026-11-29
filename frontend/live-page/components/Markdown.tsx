import type { ReactNode } from "react";
import { parseMarkdown } from "@/lib/markdown.mjs";

type Inline = {
  type: "text" | "code" | "strong" | "em" | "link" | "image";
  text?: string;
  url?: string;
  alt?: string;
  children?: Inline[];
};
type Block = {
  type: "p" | "heading" | "ul" | "ol" | "quote" | "code" | "hr";
  level?: number;
  text?: string;
  children?: Inline[];
  items?: Inline[][];
};

function inline(nodes: Inline[] = []): ReactNode[] {
  return nodes.map((node, i) => {
    switch (node.type) {
      case "code":
        return <code key={i}>{node.text}</code>;
      case "strong":
        return <strong key={i}>{inline(node.children)}</strong>;
      case "em":
        return <em key={i}>{inline(node.children)}</em>;
      case "link":
        return (
          <a key={i} href={node.url} target="_blank" rel="noreferrer">
            {inline(node.children)}
          </a>
        );
      case "image":
        return (
          // Devpost images live on external hosts; next/image needs per-host config.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={i}
            src={node.url}
            alt={node.alt || ""}
            loading="lazy"
            referrerPolicy="no-referrer"
          />
        );
      default:
        return node.text;
    }
  });
}

// Renders Devpost Markdown as React nodes: no HTML injection, http(s) links only.
export default function Markdown({ source }: { source: string }) {
  const blocks = parseMarkdown(source) as Block[];
  return (
    <div className="company-markdown">
      {blocks.map((block, i) => {
        switch (block.type) {
          case "heading":
            return (block.level || 2) <= 2 ? (
              <h3 key={i}>{inline(block.children)}</h3>
            ) : (
              <h4 key={i}>{inline(block.children)}</h4>
            );
          case "ul":
          case "ol": {
            const List = block.type;
            return (
              <List key={i}>
                {block.items?.map((item, j) => (
                  <li key={j}>{inline(item)}</li>
                ))}
              </List>
            );
          }
          case "quote":
            return <blockquote key={i}>{inline(block.children)}</blockquote>;
          case "code":
            return (
              <pre key={i}>
                <code>{block.text}</code>
              </pre>
            );
          case "hr":
            return <hr key={i} />;
          default:
            return <p key={i}>{inline(block.children)}</p>;
        }
      })}
    </div>
  );
}
