import {
  type ArgumentsHost,
  Catch,
  ConflictException,
  type HttpException,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { BaseExceptionFilter } from '@nestjs/core';
import { Prisma } from '../../generated/prisma/client.js';

/**
 * The HTTP answer for a database error no service handled itself, or null to
 * leave it a 500. Services still map the errors they expect, with a precise
 * message ("A team with this name already exists"). What reaches this is
 * mostly concurrency, where the request is fine and a retry will work.
 */
export function prismaErrorToHttp(
  error: Prisma.PrismaClientKnownRequestError,
): HttpException | null {
  switch (error.code) {
    case 'P2034': // write conflict or deadlock with another request
      return new ConflictException(
        'Someone else changed this at the same time, please retry',
      );
    case 'P2002': // unique constraint
      return new ConflictException('This already exists');
    case 'P2003': // a referenced row was removed between check and write
      return new ConflictException(
        'Something this refers to was just changed or removed, please retry',
      );
    case 'P2025': // the row to update or delete is gone
      return new NotFoundException('Not found');
    case 'P2028': // transaction timed out, e.g. waiting for a lock under load
      return new ServiceUnavailableException(
        'The server is busy, please retry',
      );
    default:
      return null;
  }
}

/** Registered globally (APP_FILTER), so it also covers future modules. */
@Catch(Prisma.PrismaClientKnownRequestError)
export class PrismaExceptionFilter extends BaseExceptionFilter {
  private readonly logger = new Logger(PrismaExceptionFilter.name);

  override catch(
    error: Prisma.PrismaClientKnownRequestError,
    host: ArgumentsHost,
  ): void {
    const http = prismaErrorToHttp(error);
    if (http) {
      // Worth seeing in the logs: frequent ones point at a hot row or a bug
      this.logger.warn(`${error.code} answered ${http.getStatus()}`);
    }
    super.catch(http ?? error, host);
  }
}
