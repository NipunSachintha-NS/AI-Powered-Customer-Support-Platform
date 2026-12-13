const FENCE_LINE = /^[ \t]*(?:```|~~~)[^\n]*(?:\n|$)/m;

/**
 * Markdown to plain text, for excerpts, search and embeddings: drops the
 * syntax and keeps the words. Code blocks are kept as they are (minus their
 * fences), so `# comment` in a shell snippet survives. Not a full Markdown
 * parser; articles are written in the app's editor, so this covers what that
 * produces.
 */
export function toPlainText(markdown: string): string {
  // Splitting on fence lines alternates prose (even) and code (odd)
  return markdown
    .split(FENCE_LINE)
    .map((part, i) => (i % 2 === 1 ? part : proseToPlainText(part)))
    .join('')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function proseToPlainText(markdown: string): string {
  return (
    markdown
      // images: drop entirely; links: keep the text
      .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      // headings, quotes, list markers, horizontal rules
      // ([ \t], not \s: \s would also eat the newline before the line)
      .replace(/^[ \t]{0,3}(#{1,6}|>|[-*+]|\d+[.)])[ \t]+/gm, '')
      .replace(/^[ \t]*([-*_][ \t]*){3,}$/gm, '')
      // emphasis and inline code
      .replace(/(\*\*|__|\*|_|~~|`)(\S(?:.*?\S)?)\1/g, '$2')
      .replace(/`/g, '')
      .replace(/[ \t]+/g, ' ')
  );
}

/** The first `length` characters of the article as plain text, cut at a word. */
export function excerpt(markdown: string, length = 180): string {
  const text = toPlainText(markdown).replace(/\s+/g, ' ');
  if (text.length <= length) return text;
  const cut = text.slice(0, length);
  const lastSpace = cut.lastIndexOf(' ');
  return `${cut.slice(0, lastSpace > length * 0.6 ? lastSpace : length).trimEnd()}…`;
}
