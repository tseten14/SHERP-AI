import { createElement, type ReactNode } from "react";
import { headingId } from "./site-guides.mjs";

function inline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  // Render a small inline subset as React nodes. Guide links use app paths or HTTPS.
  const pattern =
    /(\*\*[^*]+\*\*|`[^`]+`|\[([^\]]+)\]\((\/(?![/\\])[^\s)]*|https:\/\/[^\s)]+)\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text))) {
    if (match.index > last) {
      nodes.push(text.slice(last, match.index));
    }
    const token = match[0];
    if (token.startsWith("**")) {
      nodes.push(
        createElement(
          "strong",
          { key: `${keyPrefix}-b${index}` },
          token.slice(2, -2),
        ),
      );
    } else if (match[2] && match[3]) {
      nodes.push(
        createElement(
          "a",
          {
            key: `${keyPrefix}-a${index}`,
            href: match[3],
            className: "text-link",
          },
          match[2],
        ),
      );
    } else {
      nodes.push(
        createElement(
          "code",
          { key: `${keyPrefix}-c${index}` },
          token.slice(1, -1),
        ),
      );
    }
    last = match.index + token.length;
    index += 1;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function table(rows: string[][], key: string) {
  const [head, ...body] = rows;
  return createElement(
    "div",
    { key, className: "settings-table-wrap" },
    createElement(
      "table",
      null,
      createElement(
        "thead",
        null,
        createElement(
          "tr",
          null,
          head.map((cell, index) =>
            createElement(
              "th",
              { key: index },
              inline(cell, `${key}-h${index}`),
            ),
          ),
        ),
      ),
      createElement(
        "tbody",
        null,
        body.map((row, rowIndex) =>
          createElement(
            "tr",
            { key: rowIndex },
            row.map((cell, index) =>
              createElement(
                "td",
                { key: index },
                inline(cell, `${key}-r${rowIndex}c${index}`),
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

/**
 * Build the contents while parsing the article so headings inside fenced code
 * stay examples. Only section labels and IDs cross into the search component.
 */
export function renderDoc(markdown: string) {
  const sections: { id: string; label: string }[] = [];
  const lines = markdown.replace(/\r\n/g, "\n").split("\n");
  const blocks: ReactNode[] = [];
  let index = 0;

  const pushParagraph = (text: string) => {
    blocks.push(
      createElement("p", { key: `p${index}` }, inline(text, `p${index}`)),
    );
    index += 1;
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) continue;

    if (line.startsWith("```")) {
      const code: string[] = [];
      i += 1;
      while (i < lines.length && !lines[i].startsWith("```")) {
        code.push(lines[i]);
        i += 1;
      }
      blocks.push(
        createElement(
          "pre",
          { key: `pre${index}`, tabIndex: 0 },
          createElement("code", null, code.join("\n")),
        ),
      );
      index += 1;
      continue;
    }

    if (line.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith("|")) {
        if (!/^\|\s*-+/.test(lines[i])) {
          rows.push(
            lines[i]
              .split("|")
              .slice(1, -1)
              .map((cell) => cell.trim()),
          );
        }
        i += 1;
      }
      i -= 1;
      blocks.push(table(rows, `t${index}`));
      index += 1;
      continue;
    }

    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    if (heading) {
      const level = heading[1].length;
      const id = headingId(heading[2]);
      if (level === 2) sections.push({ id, label: heading[2] });
      const tag = level === 1 ? "h1" : level === 2 ? "h2" : "h3";
      blocks.push(
        createElement(
          tag,
          { key: `h${index}`, id, tabIndex: level === 2 ? -1 : undefined },
          inline(heading[2], `h${index}`),
        ),
      );
      index += 1;
      continue;
    }

    if (line.startsWith("- ")) {
      const items: string[] = [];
      while (i < lines.length && lines[i].startsWith("- ")) {
        items.push(lines[i].slice(2));
        i += 1;
      }
      i -= 1;
      blocks.push(
        createElement(
          "ul",
          { key: `ul${index}` },
          items.map((item, itemIndex) =>
            createElement(
              "li",
              { key: itemIndex },
              inline(item, `ul${index}-${itemIndex}`),
            ),
          ),
        ),
      );
      index += 1;
      continue;
    }

    const numbered = /^\d+\.\s+(.*)$/.exec(line);
    if (numbered) {
      const items: string[] = [];
      while (i < lines.length && /^\d+\.\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\d+\.\s+/, ""));
        i += 1;
      }
      i -= 1;
      blocks.push(
        createElement(
          "ol",
          { key: `ol${index}` },
          items.map((item, itemIndex) =>
            createElement(
              "li",
              { key: itemIndex },
              inline(item, `ol${index}-${itemIndex}`),
            ),
          ),
        ),
      );
      index += 1;
      continue;
    }

    const paragraph = [line];
    while (
      i + 1 < lines.length &&
      lines[i + 1].trim() &&
      !lines[i + 1].startsWith("#") &&
      !lines[i + 1].startsWith("- ") &&
      !lines[i + 1].startsWith("|") &&
      !lines[i + 1].startsWith("```") &&
      !/^\d+\.\s+/.test(lines[i + 1])
    ) {
      i += 1;
      paragraph.push(lines[i]);
    }
    pushParagraph(paragraph.join(" "));
  }

  return { blocks, sections };
}
