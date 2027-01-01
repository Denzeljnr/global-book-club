import { db, type Tx } from '../db';

export async function audit(adminId: string, action: string, target: string, tx: Tx = db(), reason?: string): Promise<void> {
  await tx.auditLog.create({ data: { adminId, action, target, reason } });
}
