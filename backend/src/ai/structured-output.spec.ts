import { z } from 'zod';
import { draftSchema } from '../assistant/reply-suggestion.service.js';
import { summarySchema } from '../assistant/ticket-summary.service.js';
import { triageSchema } from '../triage/ticket-triage.service.js';

type Node = {
  type?: string;
  properties?: Record<string, Node>;
  required?: string[];
  additionalProperties?: unknown;
  items?: Node;
  anyOf?: Node[];
};

/**
 * OpenAI's strict structured outputs refuse the whole request unless every
 * object closes its properties and requires all of them (nullable, never
 * optional). The e2e tests use fake models, so only this catches it.
 */
function strictModeProblems(node: Node, path = 'root'): string[] {
  const problems: string[] = [];
  if (node.type === 'object' || node.properties) {
    if (node.additionalProperties !== false) {
      problems.push(`${path}: additionalProperties must be false`);
    }
    const keys = Object.keys(node.properties ?? {});
    const missing = keys.filter((key) => !node.required?.includes(key));
    if (missing.length) {
      problems.push(`${path}: not required: ${missing.join(', ')}`);
    }
  }
  for (const [key, child] of Object.entries(node.properties ?? {})) {
    problems.push(...strictModeProblems(child, `${path}.${key}`));
  }
  if (node.items) problems.push(...strictModeProblems(node.items, `${path}[]`));
  node.anyOf?.forEach((child, i) =>
    problems.push(...strictModeProblems(child, `${path}|${i}`)),
  );
  return problems;
}

describe('answer formats sent to OpenAI', () => {
  it.each([
    ['reply draft', draftSchema],
    ['conversation summary', summarySchema],
    ['ticket triage', triageSchema],
  ])('%s meets strict mode', (_name, schema) => {
    // What @nestjs/ai sends: the input side, as draft-07
    const root = z.toJSONSchema(schema, {
      target: 'draft-07',
      io: 'input',
    }) as Node;
    expect(strictModeProblems(root)).toEqual([]);
  });
});
