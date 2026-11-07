// DDB descriptions are simple HTML (p, strong, em, a, ul/ol/li, table, br). Turn them into sheet text:
// one line per block, "• " for list items, tabs between table cells.
const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", mdash: "—", ndash: "–", hellip: "…", times: "×", minus: "−" };

function decode(s) {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
    if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

export function htmlToText(html) {
  if (!html) return "";
  const s = String(html)
    .replace(/\r/g, "")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<\/t[dh]>\s*<t[dh][^>]*>/gi, "\t")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|tr|h[1-6]|ul|ol|table|thead|tbody|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, "");
  return decode(s)
    .split("\n")
    .map((l) => l.replace(/[  ]+/g, " ").replace(/^ +| +$/g, ""))
    .filter((l) => l.length)
    .join("\n");
}
