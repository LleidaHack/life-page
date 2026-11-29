// Minimal, safe Markdown subset for Devpost "About the project" text.
// Produces plain data (no HTML strings); the component renders React nodes.

const INLINE =
  /(`[^`\n]+`)|(\*\*[^*\n]+\*\*|__[^_\n]+__)|(\*[^*\s][^*\n]*\*|_[^_\s][^_\n]*_)|(!?\[[^\]\n]*\]\([^)\s]+\))/g;

export function safeHref(value) {
  try {
    const url = new URL(value);
    return ["http:", "https:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

export function parseInline(text) {
  const out = [];
  let last = 0;
  for (const match of text.matchAll(INLINE)) {
    if (match.index > last)
      out.push({ type: "text", text: text.slice(last, match.index) });
    const [token] = match;
    if (match[1]) out.push({ type: "code", text: token.slice(1, -1) });
    else if (match[2])
      out.push({ type: "strong", children: parseInline(token.slice(2, -2)) });
    else if (match[3])
      out.push({ type: "em", children: parseInline(token.slice(1, -1)) });
    else {
      const [, bang, label, url] = token.match(
        /^(!?)\[([^\]]*)\]\(([^)\s]+)\)$/,
      );
      const href = safeHref(url);
      if (!href) out.push({ type: "text", text: label });
      else if (bang) out.push({ type: "image", url: href, alt: label });
      else out.push({ type: "link", url: href, children: parseInline(label) });
    }
    last = match.index + token.length;
  }
  if (last < text.length) out.push({ type: "text", text: text.slice(last) });
  return out;
}

export function parseMarkdown(source) {
  const lines = String(source || "")
    .replace(/\r\n?/g, "\n")
    .split("\n");
  const blocks = [];
  let paragraph = [];
  const flush = () => {
    if (paragraph.length) {
      blocks.push({ type: "p", children: parseInline(paragraph.join(" ")) });
      paragraph = [];
    }
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.startsWith("```")) {
      flush();
      const code = [];
      for (i++; i < lines.length && !lines[i].trim().startsWith("```"); i++)
        code.push(lines[i]);
      blocks.push({ type: "code", text: code.join("\n") });
      continue;
    }
    if (!trimmed) {
      flush();
      continue;
    }
    const heading = trimmed.match(/^(#{1,6})\s+(.*?)\s*#*$/);
    if (heading) {
      flush();
      blocks.push({
        type: "heading",
        level: heading[1].length,
        children: parseInline(heading[2]),
      });
      continue;
    }
    const list = trimmed.match(/^([-*+]|\d+[.)])\s+(.*)$/);
    if (list) {
      flush();
      const ordered = /\d/.test(list[1]);
      const items = [];
      for (; i < lines.length; i++) {
        const item = lines[i].trim().match(/^([-*+]|\d+[.)])\s+(.*)$/);
        if (!item || /\d/.test(item[1]) !== ordered) break;
        items.push(parseInline(item[2]));
      }
      i--;
      blocks.push({ type: ordered ? "ol" : "ul", items });
      continue;
    }
    if (trimmed.startsWith(">")) {
      flush();
      const quote = [];
      for (; i < lines.length && lines[i].trim().startsWith(">"); i++)
        quote.push(lines[i].trim().replace(/^>\s?/, ""));
      i--;
      blocks.push({ type: "quote", children: parseInline(quote.join(" ")) });
      continue;
    }
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flush();
      blocks.push({ type: "hr" });
      continue;
    }
    paragraph.push(trimmed);
  }
  flush();
  return blocks;
}
