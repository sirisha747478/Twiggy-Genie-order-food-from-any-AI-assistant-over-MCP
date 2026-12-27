import type { NextFunction, Request, Response } from 'express';
import { getDb } from '../db/database.js';
import { AuthError, verifyBearerToken } from '../services/authService.js';
import type { PublicUser } from '../types.js';

export interface AuthenticatedRequest extends Request {
  user?: PublicUser;
  bearerToken?: string;
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice('Bearer '.length).trim();
  }
  // Also allow query token for SSE EventSource endpoints where headers cannot be set
  if (typeof req.query.token === 'string' && req.query.token.trim()) {
    return req.query.token.trim();
  }
  return null;
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Missing Authorization: Bearer <token> header.' });
    return;
  }
  try {
    const db = getDb();
    const user = verifyBearerToken(db, token);
    req.user = user;
    req.bearerToken = token;
    next();
  } catch (err) {
    if (err instanceof AuthError) {
      res.status(err.statusCode).json({ error: err.message });
      return;
    }
    res.status(401).json({ error: 'Authentication failed.' });
  }
}
