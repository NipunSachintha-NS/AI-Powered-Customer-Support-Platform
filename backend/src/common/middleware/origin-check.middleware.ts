import type { NextFunction, Request, Response } from 'express';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF defence for cookie-authenticated endpoints (login, refresh, logout).
 * Browsers always send an Origin header on cross-site POSTs, so a state-changing
 * request whose Origin isn't our frontend is rejected. Requests without an Origin
 * (curl, server-to-server, tests) can't carry a victim's cookies and are allowed.
 */
export function originCheck(allowedOrigin: string) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const origin = req.headers.origin;
    if (SAFE_METHODS.has(req.method) || !origin || origin === allowedOrigin) {
      next();
      return;
    }
    res.status(403).json({
      statusCode: 403,
      message: 'Origin not allowed',
      error: 'Forbidden',
    });
  };
}
