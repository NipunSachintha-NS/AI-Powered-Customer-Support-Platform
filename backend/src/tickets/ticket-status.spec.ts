import { describe, expect, it } from 'vitest';
import { TicketStatus } from '../generated/prisma/client.js';
import { canTransition, statusTimestamps } from './ticket-status.js';

const { OPEN, IN_PROGRESS, WAITING_ON_CUSTOMER, RESOLVED, CLOSED } =
  TicketStatus;

describe('canTransition', () => {
  it.each([
    [OPEN, IN_PROGRESS],
    [IN_PROGRESS, WAITING_ON_CUSTOMER],
    [WAITING_ON_CUSTOMER, RESOLVED],
    [RESOLVED, OPEN],
    [RESOLVED, CLOSED],
    [CLOSED, OPEN],
  ])('allows %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(true);
  });

  it.each([
    [CLOSED, IN_PROGRESS],
    [CLOSED, RESOLVED],
    [CLOSED, WAITING_ON_CUSTOMER],
    [RESOLVED, WAITING_ON_CUSTOMER],
  ])('rejects %s -> %s', (from, to) => {
    expect(canTransition(from, to)).toBe(false);
  });

  it('treats staying in the same status as not a transition', () => {
    for (const status of Object.values(TicketStatus)) {
      expect(canTransition(status, status)).toBe(false);
    }
  });
});

describe('statusTimestamps', () => {
  const now = new Date('2026-12-12T10:00:00Z');
  const earlier = new Date('2026-12-11T10:00:00Z');

  it('stamps resolvedAt when resolving', () => {
    expect(statusTimestamps(RESOLVED, { resolvedAt: null }, now)).toEqual({
      resolvedAt: now,
      closedAt: null,
    });
  });

  it('keeps the original resolvedAt when closing a resolved ticket', () => {
    expect(statusTimestamps(CLOSED, { resolvedAt: earlier }, now)).toEqual({
      resolvedAt: earlier,
      closedAt: now,
    });
  });

  it('leaves resolvedAt empty when closing a ticket that was never resolved', () => {
    expect(statusTimestamps(CLOSED, { resolvedAt: null }, now)).toEqual({
      resolvedAt: null,
      closedAt: now,
    });
  });

  it('clears both when reopening', () => {
    expect(statusTimestamps(OPEN, { resolvedAt: earlier }, now)).toEqual({
      resolvedAt: null,
      closedAt: null,
    });
  });
});
