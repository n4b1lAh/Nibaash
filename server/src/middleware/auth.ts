import crypto from 'node:crypto';
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { AppDatabase } from '../db/database.js';
import { AuditActor } from '../services/audit.js';

export const JWT_SECRET =
  process.env.VAARA_JWT_SECRET || 'vaara-property-accounting-secure-jwt-key-2026';

function getEncryptionKey(): Buffer {
  return crypto.createHash('sha256').update(JWT_SECRET).digest();
}

export function encryptPasswordForAdmin(plainText: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getEncryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptPasswordForAdmin(cipherText: string | null | undefined): string {
  if (!cipherText || !cipherText.includes(':')) return '';
  try {
    const [ivHex, tagHex, dataHex] = cipherText.split(':');
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      getEncryptionKey(),
      Buffer.from(ivHex, 'hex')
    );
    decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(dataHex, 'hex')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return '';
  }
}

export interface AuthUser {
  id: number;
  username: string;
  fullName: string;
  role: 'ADMIN' | 'CASHIER';
  assignedPropertyId: number | null;
  assignedPropertyName: string | null;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      db: AppDatabase;
    }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign(
    {
      sub: user.id,
      username: user.username,
      role: user.role,
      assignedPropertyId: user.assignedPropertyId,
    },
    JWT_SECRET,
    { expiresIn: '24h' }
  );
}

export function toAuditActor(user: AuthUser): AuditActor {
  return {
    id: user.id,
    fullName: user.fullName,
    role: user.role,
  };
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const bearer = req.headers.authorization?.startsWith('Bearer ')
    ? req.headers.authorization.slice(7)
    : undefined;
  const cookieToken = req.cookies?.vaara_token as string | undefined;
  const token = bearer || cookieToken;

  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const payload = jwt.verify(token, JWT_SECRET) as unknown as { sub: number };
    const row = req.db.get<{
      id: number;
      username: string;
      full_name: string;
      role: 'ADMIN' | 'CASHIER';
      assigned_property_id: number | null;
      assigned_property_name: string | null;
      is_active: number;
    }>(
      `SELECT u.id, u.username, u.full_name, u.role, u.assigned_property_id, u.is_active,
              p.name AS assigned_property_name
       FROM users u
       LEFT JOIN properties p ON p.id = u.assigned_property_id
       WHERE u.id = ?`,
      payload.sub
    );

    if (!row || !row.is_active) {
      res.status(401).json({ error: 'Account inactive or not found' });
      return;
    }

    if (row.role === 'CASHIER' && !row.assigned_property_id) {
      res.status(403).json({ error: 'Cashier is not assigned to any property' });
      return;
    }

    req.user = {
      id: row.id,
      username: row.username,
      fullName: row.full_name,
      role: row.role,
      assignedPropertyId: row.assigned_property_id,
      assignedPropertyName: row.assigned_property_name,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session' });
  }
}

export function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.user.role !== 'ADMIN') {
    res.status(403).json({ error: 'Admin access required' });
    return;
  }
  next();
}

/**
 * Enforces strict property isolation for Cashiers (SRS Rules 1 & 2).
 * - If Cashier passes another propertyId, throws 403.
 * - If Cashier omits propertyId, automatically scopes to their assigned property.
 * - If Admin passes propertyId, uses it; if omitted, returns undefined (all properties).
 */
export function resolveScopedPropertyId(
  user: AuthUser,
  requestedPropertyId?: number | string | null
): number | undefined {
  const parsed =
    requestedPropertyId !== undefined &&
    requestedPropertyId !== null &&
    String(requestedPropertyId).trim() !== '' &&
    String(requestedPropertyId) !== 'ALL'
      ? Number(requestedPropertyId)
      : undefined;

  if (user.role === 'CASHIER') {
    if (!user.assignedPropertyId) {
      throw new ForbiddenError('Cashier has no assigned property');
    }
    if (parsed !== undefined && parsed !== user.assignedPropertyId) {
      throw new ForbiddenError('Access denied: You can only access your assigned property');
    }
    return user.assignedPropertyId;
  }

  return parsed !== undefined && !Number.isNaN(parsed) ? parsed : undefined;
}

export function assertCanAccessProperty(user: AuthUser, propertyId: number): void {
  if (user.role === 'CASHIER' && user.assignedPropertyId !== propertyId) {
    throw new ForbiddenError('Access denied: You can only access your assigned property');
  }
}

export class ForbiddenError extends Error {
  public status = 403;
  constructor(message: string) {
    super(message);
    this.name = 'ForbiddenError';
  }
}
