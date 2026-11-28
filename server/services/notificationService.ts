import { db } from '../db.ts';

export function notifyUser(
  userId: number,
  title: string,
  message: string,
  category = 'ORDER'
): void {
  try {
    db.prepare(
      `INSERT INTO notifications (user_id, target_role, title, message, category)
       VALUES (?, '', ?, ?, ?)`
    ).run(userId, title, message, category);
  } catch {
    // Non-fatal
  }
}

export function notifyRole(
  targetRole: 'ADMIN' | 'WAREHOUSE_MANAGER' | 'PHARMACIST' | 'SUPPLIER' | 'DELIVERY_PARTNER',
  title: string,
  message: string,
  category = 'ALERT'
): void {
  try {
    db.prepare(
      `INSERT INTO notifications (user_id, target_role, title, message, category)
       VALUES (NULL, ?, ?, ?, ?)`
    ).run(targetRole, title, message, category);
  } catch {
    // Non-fatal
  }
}

export function listNotificationsForUser(userId: number, role: string) {
  return db
    .prepare(
      `SELECT * FROM notifications
       WHERE user_id = ? OR (user_id IS NULL AND target_role = ?)
       ORDER BY id DESC LIMIT 50`
    )
    .all(userId, role);
}

export function markNotificationRead(id: number, userId: number, role: string) {
  db.prepare(
    `UPDATE notifications SET is_read = 1
     WHERE id = ? AND (user_id = ? OR (user_id IS NULL AND target_role = ?))`
  ).run(id, userId, role);
}
