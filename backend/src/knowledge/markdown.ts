const FENCE_LINE = /^[ \t]*(?:```|~~~)[^\n]*(?:\n|$)/m;

/**
 * Markdown to plain text, for excerpts, search and embeddings: drops the
 * syntax and keeps the words. Code blocks are kept as they are (minus their
 * fences), so `# comment` in a shell snippet survives. Not a full Markdown
 * parser; articles are written in the app's editor, so this covers what that
 * produces.
 */
export function toPlainText(
  markdown: string,
  { endBlocks = false }: { endBlocks?: boolean } = {},
): string {
  // Splitting on fence lines alternates prose (even) and code (odd)
  return markdown
    .split(FENCE_LINE)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : proseToPlainText(endBlocks ? endWithFullStop(part) : part),
    )
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const BLOCK_LINE = /^[ \t]{0,3}(?:#{1,6}|[-*+]|\d+[.)])[ \t]+.*$/gm;
const ENDS_SENTENCE = /[.!?:;,…]$/;

/**
 * Headings and list items usually end without punctuation. A full stop on
 * each keeps them from running into the next sentence once lines are joined.
 */
function endWithFullStop(markdown: string): string {
  return markdown.replace(BLOCK_LINE, (line) => {
    const text = line.trimEnd();
    return ENDS_SENTENCE.test(text) || !/[\p{L}\p{N}]/u.test(text)
      ? text
      : `${text}.`;
  });
}

function proseToPlainText(markdown: string): string {
  return (
    markdown
      // images: drop entirely; links: keep the text
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      // horizontal rules (before list markers: "- - -" is a rule), then
      // headings, quotes and list markers
      // ([ \t], not \s: \s would also eat the newline before the line)
      .replace(/^[ \t]*([-*_][ \t]*){3,}$/gm, '')
      .replace(/^[ \t]{0,3}(#{1,6}|>|[-*+]|\d+[.)])[ \t]+/gm, '')
      // emphasis and inline code
      .replace(/(\*\*|__|\*|_|~~|`)(\S(?:.*?\S)?)\1/g, '$2')
      .replace(/`/g, '')
      .replace(/[ \t]+/g, ' ')
  );
}

/**
 * The first `length` characters of the article as plain text on one line, cut
 * at a word. Headings and list items end with a full stop.
 */
export function excerpt(markdown: string, length = 180): string {
  const text = toPlainText(markdown, { endBlocks: true }).replace(/\s+/g, ' ');
  if (text.length <= length) return text;
  const cut = text.slice(0, length);
  const lastSpace = cut.lastIndexOf(' ');
  return `${cut.slice(0, lastSpace > length * 0.6 ? lastSpace : length).trimEnd()}…`;
}
