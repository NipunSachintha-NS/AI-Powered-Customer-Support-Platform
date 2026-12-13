import { AsyncLocalStorage } from 'node:async_hooks';
import { Injectable, type NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

/** Where the current request came from, for the audit log. */
export interface RequestContext {
  ipAddress?: string;
  userAgent?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

/** The current request's context, or an empty one outside a request (jobs). */
export const currentRequest = (): RequestContext => storage.getStore() ?? {};

/**
 * Makes the client IP and user agent available to services without passing
 * them through every call. Registered as Nest middleware (AppModule), which
 * runs after the body parser: middleware registered before it with app.use()
 * would lose the context, because the body is read in stream callbacks that
 * run outside it.
 */
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    storage.run(
      {
        ipAddress: req.ip,
        userAgent: req.headers['user-agent']?.slice(0, 512),
      },
      next,
    );
  }
}
