import type { RequestHandler } from 'express';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import type { UserRole } from '../models/User.js';

export interface AuthenticatedUser {
  id: string;
  email: string;
  role: UserRole;
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedUser;
    }
  }
}

export function authenticate(jwtSecret: string): RequestHandler {
  return (request, response, next) => {
    const authorization = request.get('authorization');
    const match = authorization?.match(/^Bearer\s+(\S+)$/i);
    if (!match) {
      response.status(401).json({ error: 'Authentication required' });
      return;
    }

    try {
      const payload = jwt.verify(match[1], jwtSecret);
      if (typeof payload === 'string' || !isAuthenticatedPayload(payload)) {
        response.status(401).json({ error: 'Authentication required' });
        return;
      }

      request.auth = {
        id: payload.id,
        email: payload.email,
        role: payload.role,
      };
      next();
    } catch {
      response.status(401).json({ error: 'Authentication required' });
    }
  };
}

export function authorizeRoles(...roles: UserRole[]): RequestHandler {
  if (roles.length === 0) {
    throw new Error('At least one authorized role must be specified');
  }

  return (request, response, next) => {
    if (!request.auth) {
      response.status(401).json({ error: 'Authentication required' });
      return;
    }

    if (!roles.includes(request.auth.role)) {
      response.status(403).json({ error: 'Insufficient permissions' });
      return;
    }

    next();
  };
}

function isAuthenticatedPayload(
  payload: JwtPayload,
): payload is JwtPayload & { id: string; email: string; role: UserRole } {
  return (
    typeof payload.id === 'string' &&
    payload.id.length > 0 &&
    payload.id === payload.sub &&
    typeof payload.email === 'string' &&
    (payload.role === 'fan' || payload.role === 'admin')
  );
}
