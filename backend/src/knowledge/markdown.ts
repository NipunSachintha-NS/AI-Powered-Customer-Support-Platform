/**
 * Markdown to plain text, for excerpts and search: drops the syntax and keeps
 * the words. Not a full Markdown parser; articles are written in the app's
 * editor, so this covers what that produces.
 */
export function toPlainText(markdown: string): string {
  return (
    markdown
      // fenced code blocks: keep the code, drop the fences
      .replace(/^```[^\n]*\n?/gm, '')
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
      .replace(/\n{3,}/g, '\n\n')
      .trim()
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
