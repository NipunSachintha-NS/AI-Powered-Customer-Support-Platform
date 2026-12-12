import { Prisma } from '../generated/prisma/client.js';

/** Prisma error codes this app reacts to. https://pris.ly/d/prisma-errors */
export const PrismaCode = {
  UniqueViolation: 'P2002',
  ForeignKeyViolation: 'P2003',
  RecordNotFound: 'P2025',
  SerializationFailure: 'P2034',
} as const;

export function isPrismaError(
  error: unknown,
  code: (typeof PrismaCode)[keyof typeof PrismaCode],
): error is Prisma.PrismaClientKnownRequestError {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError && error.code === code
  );
}
