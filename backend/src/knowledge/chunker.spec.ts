import { chunkArticle, MAX_CHUNK_CHARS } from './chunker.js';

describe('chunkArticle', () => {
  it('makes one chunk per section, with the heading path', () => {
    const md = [
      'Intro before any heading.',
      '## Reset by email',
      'Click **Forgot password**.',
      '### If the email never arrives',
      'Check your spam folder.',
      '## Reset by phone',
      'Call us.',
    ].join('\n');
    expect(chunkArticle('Passwords', md)).toEqual([
      {
        position: 0,
        heading: 'Passwords',
        content: 'Intro before any heading.',
      },
      {
        position: 1,
        heading: 'Passwords › Reset by email',
        content: 'Click Forgot password.',
      },
      {
        position: 2,
        heading: 'Passwords › Reset by email › If the email never arrives',
        content: 'Check your spam folder.',
      },
      {
        position: 3,
        heading: 'Passwords › Reset by phone',
        content: 'Call us.',
      },
    ]);
  });

  it('skips headings with no text under them', () => {
    const chunks = chunkArticle(
      'T',
      '# Empty\n\n## Also empty\n\n## Full\nText',
    );
    expect(chunks).toEqual([
      { position: 0, heading: 'T › Empty › Full', content: 'Text' },
    ]);
  });

  it('ignores # lines inside code fences', () => {
    const md = '## Install\n```bash\n# not a heading\nnpm i\n```\nDone.';
    const chunks = chunkArticle('T', md);
    expect(chunks).toHaveLength(1);
    expect(chunks[0]!.content).toBe('# not a heading\nnpm i\nDone.');
  });

  it('splits a long section at paragraph boundaries', () => {
    const paragraph = 'word '.repeat(200).trim(); // 999 chars
    const md = `## Long\n${paragraph}\n\n${paragraph}\n\n${paragraph}`;
    const chunks = chunkArticle('T', md);
    expect(chunks).toHaveLength(3);
    for (const chunk of chunks) {
      expect(chunk.heading).toBe('T › Long');
      expect(chunk.content).toBe(paragraph);
    }
  });

  it('splits a giant paragraph by sentences and words, never over the limit', () => {
    const sentences = 'This is a sentence about billing. '.repeat(120);
    const noPunctuation = 'x'.repeat(10) + ' ' + 'y '.repeat(2000);
    for (const text of [sentences, noPunctuation]) {
      const chunks = chunkArticle('T', text);
      expect(chunks.length).toBeGreaterThan(1);
      for (const chunk of chunks) {
        expect(chunk.content.length).toBeLessThanOrEqual(MAX_CHUNK_CHARS);
        expect(chunk.content.length).toBeGreaterThan(0);
      }
    }
  });

  it('returns no chunks for an article without text', () => {
    expect(chunkArticle('T', '# Only a heading')).toEqual([]);
  });
});
