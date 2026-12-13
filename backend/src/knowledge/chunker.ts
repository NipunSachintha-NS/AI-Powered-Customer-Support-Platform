import { toPlainText } from './markdown.js';

export interface Chunk {
  position: number;
  /** "Article title › Section › Subsection" */
  heading: string;
  /** Plain text of the section (or part of it) */
  content: string;
}

/**
 * About 300-400 tokens. Small enough that a match points at the right part of
 * an article and several chunks fit in an AI prompt; big enough to keep a
 * thought together.
 */
export const MAX_CHUNK_CHARS = 1_500;

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const FENCE = /^\s*(```|~~~)/;

/**
 * Splits an article into chunks along its Markdown headings. Each chunk
 * carries the path of headings above it, so a chunk that says "Click Reset"
 * is still found by "how do I reset my password", and an AI answer can name
 * the section it used. A long section is split further at paragraph, then
 * sentence, boundaries.
 */
export function chunkArticle(title: string, markdown: string): Chunk[] {
  const sections: { path: string[]; lines: string[] }[] = [];
  // Open headings, outermost first: a new heading closes those at its level or deeper
  let open: { level: number; text: string }[] = [];
  let current = { path: [] as string[], lines: [] as string[] };
  let inFence = false;

  for (const line of markdown.split(/\r?\n/)) {
    if (FENCE.test(line)) inFence = !inFence;
    const heading = inFence ? null : HEADING.exec(line);
    if (!heading) {
      current.lines.push(line);
      continue;
    }
    sections.push(current);
    const level = heading[1]!.length;
    open = [
      ...open.filter((h) => h.level < level),
      { level, text: toPlainText(heading[2]!) },
    ];
    current = { path: open.map((h) => h.text), lines: [] };
  }
  sections.push(current);

  const chunks: Chunk[] = [];
  for (const section of sections) {
    const text = toPlainText(section.lines.join('\n'));
    if (!text) continue;
    const heading = [title, ...section.path].join(' › ');
    for (const content of splitText(text, MAX_CHUNK_CHARS)) {
      chunks.push({ position: chunks.length, heading, content });
    }
  }
  return chunks;
}

/** Greedy packing of paragraphs (then sentences, then words) up to `max` chars. */
function splitText(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const parts = pieces(text, max);
  const out: string[] = [];
  let buffer = '';
  for (const part of parts) {
    const joined = buffer ? `${buffer}\n\n${part}` : part;
    if (joined.length <= max) {
      buffer = joined;
    } else {
      if (buffer) out.push(buffer);
      buffer = part;
    }
  }
  if (buffer) out.push(buffer);
  return out;
}

/** Paragraphs, with any paragraph over `max` broken into sentences or words. */
function pieces(text: string, max: number): string[] {
  return text.split(/\n{2,}/).flatMap((paragraph) => {
    if (paragraph.length <= max) return [paragraph];
    const sentences = paragraph.match(/[^.!?]+(?:[.!?]+|$)\s*/g) ?? [paragraph];
    return sentences.flatMap((sentence) =>
      sentence.length <= max ? [sentence.trim()] : hardWrap(sentence, max),
    );
  });
}

function hardWrap(text: string, max: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > max) {
      out.push(line);
      line = '';
    }
    line = line ? `${line} ${word}` : word.slice(0, max);
  }
  if (line) out.push(line);
  return out;
}
