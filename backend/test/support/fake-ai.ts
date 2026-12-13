import { FakeEmbeddingModel, FakeModel } from '@nestjs/ai/testing';

const DIMENSIONS = 1536;
const STOP_WORDS = new Set(
  'a an and are as at be by can do does for from how i if in is it my of on or our the to we what when where which who why will with you your'.split(
    ' ',
  ),
);

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * A stand-in for a real embedding: each word (crudely stemmed, stop words
 * dropped) adds 1 to one of 1536 slots, then the vector is normalised. Texts
 * sharing words are close, texts sharing none are orthogonal: enough to test
 * that search by meaning ranks and filters correctly, deterministically and
 * offline. (A real model would also match synonyms.)
 */
export function hashEmbedding(text: string): number[] {
  const vector = Array.from({ length: DIMENSIONS }, () => 0);
  for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    if (STOP_WORDS.has(word)) continue;
    const stem = word.replace(/(ing|ed|es|s)$/, '');
    vector[hash(stem) % DIMENSIONS]! += 1;
  }
  const norm = Math.hypot(...vector);
  if (norm === 0) {
    vector[0] = 1; // pgvector can't compare a zero vector by cosine
    return vector;
  }
  return vector.map((v) => v / norm);
}

/** Embeds every value with hashEmbedding. Records calls, like any fake. */
export const hashingEmbedder = () =>
  new FakeEmbeddingModel((call) => ({
    embeddings: call.values.map(hashEmbedding),
  }));

/** A chat model no test expects to be called: fails loudly if it is. */
export const unexpectedChat = () =>
  new FakeModel(() => new Error('Unexpected chat model call in a test'));
