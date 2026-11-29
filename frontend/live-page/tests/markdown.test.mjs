import { test } from "node:test";
import assert from "node:assert/strict";
import { parseInline, parseMarkdown } from "../lib/markdown.mjs";

test("parses Devpost headings, emphasis, code and lists", () => {
  const blocks = parseMarkdown(
    "## Inspiration\n\nA **bold** idea with `range(1, 5)`.\n\n- one\n- two\n\n1. first\n2. second",
  );
  assert.deepEqual(
    blocks.map((b) => b.type),
    ["heading", "p", "ul", "ol"],
  );
  assert.equal(blocks[0].level, 2);
  assert.deepEqual(
    blocks[1].children.map((n) => n.type),
    ["text", "strong", "text", "code", "text"],
  );
  assert.equal(blocks[2].items.length, 2);
});

test("only keeps http(s) links and images", () => {
  const nodes = parseInline(
    "[ok](https://a.dev) [bad](javascript:alert(1)) ![img](https://i.dev/x.png)",
  );
  assert.deepEqual(
    nodes.filter((n) => n.type !== "text").map((n) => n.type),
    ["link", "image"],
  );
  assert.ok(!JSON.stringify(nodes).includes("javascript:"));
});

test("keeps fenced code verbatim", () => {
  const [block] = parseMarkdown("```\n**not bold**\n```");
  assert.deepEqual(block, { type: "code", text: "**not bold**" });
});
