import { AppDatabase, getBangladeshDateTime } from '../db/database.js';

export interface AuditActor {
  id: number | null;
  fullName: string;
  role: 'ADMIN' | 'CASHIER' | 'SYSTEM';
}

export interface AuditLogInput {
  actor: AuditActor;
  action: string;
  entityType: string;
  entityId?: number | null;
  propertyId?: number | null;
  tenantId?: number | null;
  previousValue?: unknown;
  newValue?: unknown;
  now?: Date;
}

export function recordAuditLog(db: AppDatabase, input: AuditLogInput): number {
  const dt = getBangladeshDateTime(input.now);
  const prevStr =
    input.previousValue === undefined || input.previousValue === null
      ? null
      : JSON.stringify(input.previousValue);
  const newStr =
    input.newValue === undefined || input.newValue === null
      ? null
      : JSON.stringify(input.newValue);

  const result = db.run(
    `INSERT INTO audit_logs (
      user_id, user_name, user_role, action, entity_type, entity_id,
      property_id, tenant_id, previous_value, new_value, audit_date, audit_time, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    input.actor.id,
    input.actor.fullName,
    input.actor.role,
    input.action,
    input.entityType,
    input.entityId ?? null,
    input.propertyId ?? null,
    input.tenantId ?? null,
    prevStr,
    newStr,
    dt.date,
    dt.time,
    dt.iso
  );
  return result.lastInsertRowid;
}
