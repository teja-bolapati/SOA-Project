import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { db } from './db.ts';

export type UserRole =
  | 'ADMIN'
  | 'CUSTOMER'
  | 'PHARMACIST'
  | 'WAREHOUSE_MANAGER'
  | 'SUPPLIER'
  | 'DELIVERY_PARTNER';

export interface AuthPayload {
  userId: number;
  email: string;
  role: UserRole;
  name: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthPayload;
}

const JWT_SIGNING_SECRET = process.env.JWT_SECRET || crypto.randomBytes(32).toString('hex');

export function hashPassword(plain: string): string {
  return bcrypt.hashSync(plain, 10);
}

export function verifyPassword(plain: string, hash: string): boolean {
  if (!hash || hash.startsWith('$2b$10$DISABLED')) return false;
  return bcrypt.compareSync(plain, hash);
}

export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, JWT_SIGNING_SECRET, { expiresIn: '12h' });
}

export function verifyToken(token: string): AuthPayload {
  return jwt.verify(token, JWT_SIGNING_SECRET) as AuthPayload;
}

export function logAudit(
  actor: { id?: number | null; email: string; role: string },
  action: string,
  resourceType: string,
  resourceId: string | number,
  details = ''
): void {
  try {
    db.prepare(`
      INSERT INTO audit_logs (actor_id, actor_email, role, action, resource_type, resource_id, details)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(actor.id ?? null, actor.email, actor.role, action, resourceType, String(resourceId), details);
  } catch {
    // Audit insert failure should not interrupt primary transaction
  }
}

export function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Missing Bearer JWT token.' });
    return;
  }
  const token = header.slice(7).trim();
  try {
    const decoded = verifyToken(token);
    const userRow = db.prepare('SELECT id, email, role, name, active FROM users WHERE id = ?').get(decoded.userId) as
      | { id: number; email: string; role: UserRole; name: string; active: number }
      | undefined;
    if (!userRow || userRow.active !== 1) {
      res.status(401).json({ error: 'Account is inactive or no longer exists.' });
      return;
    }
    req.user = {
      userId: userRow.id,
      email: userRow.email,
      role: userRow.role,
      name: userRow.name,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired JWT token.' });
  }
}

export function optionalAuth(req: AuthenticatedRequest, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (header && header.startsWith('Bearer ')) {
    try {
      const decoded = verifyToken(header.slice(7).trim());
      const userRow = db.prepare('SELECT id, email, role, name, active FROM users WHERE id = ?').get(decoded.userId) as
        | { id: number; email: string; role: UserRole; name: string; active: number }
        | undefined;
      if (userRow && userRow.active === 1) {
        req.user = {
          userId: userRow.id,
          email: userRow.email,
          role: userRow.role,
          name: userRow.name,
        };
      }
    } catch {
      // Ignore invalid optional token
    }
  }
  next();
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({
        error: `Access denied. Required role: ${allowedRoles.join(' or ')}.`,
      });
      return;
    }
    next();
  };
}
