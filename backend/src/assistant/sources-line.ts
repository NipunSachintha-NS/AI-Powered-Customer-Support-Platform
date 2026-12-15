const PREFIX = 'SOURCES:';
/** The line and whatever list the model wrote in it; never crosses its end. */
const LINE =
  /^\**SOURCES\**:(?:[ \t,;.[\]()#&*–-]|\d+|\b(?:none|n\/a|and|sections?)\b)*/i;
const RANGE = /(\d+)(?:\s*[–-]\s*(\d+))?/g;
/** Without a line break by then, the answer started on the same line. */
const MAX_LENGTH = 200;

/**
 * Splits a streamed answer that starts with a line such as `SOURCES: 1, 3`
 * or `SOURCES: none` into the numbers and the text after it. The line arrives
 * in pieces, so text is held back until it's complete. A model that forgets
 * it costs the citations, never the answer.
 */
export class SourcesLine {
  sources: number[] = [];
  private held = '';
  private state: 'line' | 'gap' | 'text' = 'line';

  /** Takes the next piece of the stream; returns the text ready to show. */
  push(piece: string): string {
    if (this.state === 'text') return piece;
    this.held = (this.held + piece).trimStart();
    if (this.state === 'line') {
      const start = this.held
        .replaceAll('*', '')
        .slice(0, PREFIX.length)
        .toUpperCase();
      const complete =
        this.held.includes('\n') || this.held.length > MAX_LENGTH;
      if (PREFIX.startsWith(start) && !complete) return '';
      this.readLine();
    }
    return this.release();
  }

  /** The stream is over: returns what was still held back. */
  end(): string {
    if (this.state === 'line') this.readLine();
    return this.release();
  }

  private readLine() {
    const line = LINE.exec(this.held)?.[0] ?? '';
    for (const [, from, to = from] of line.matchAll(RANGE)) {
      // "1-3" is three sections; the cap is for a made-up "1-99999999"
      const last = Math.min(Number(to), Number(from) + 20);
      for (let n = Number(from); n <= last; n++) this.sources.push(n);
    }
    this.held = this.held.slice(line.length).trimStart();
    this.state = 'gap';
  }

  private release(): string {
    const text = this.held;
    this.held = '';
    if (text) this.state = 'text';
    return text;
  }
}
