import { EventEmitter } from 'node:events';
import { v4 as uuidv4 } from 'uuid';
import type { DatabaseSync } from 'node:sqlite';
import { config } from '../config.js';
import type { OrderStatus } from '../types.js';

const TRANSITIONS: Record<string, { next: OrderStatus; note: string }> = {
  PLACED: { next: 'ACCEPTED', note: 'Restaurant accepted your order.' },
  ACCEPTED: { next: 'PREPARING', note: 'Kitchen is preparing your food.' },
  PREPARING: { next: 'OUT_FOR_DELIVERY', note: 'Delivery partner picked up your order and is on the way.' },
  OUT_FOR_DELIVERY: { next: 'DELIVERED', note: 'Order delivered. Enjoy your meal!' },
};

export const orderEventBus = new EventEmitter();

let simulatorTimer: NodeJS.Timeout | null = null;

export function advanceOrdersOnce(db: DatabaseSync): number {
  const activeOrders = db
    .prepare("SELECT id, user_id, status FROM orders WHERE status IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY')")
    .all() as { id: string; user_id: string; status: OrderStatus }[];

  let updatedCount = 0;
  const now = new Date().toISOString();

  for (const ord of activeOrders) {
    const transition = TRANSITIONS[ord.status];
    if (!transition) continue;

    db.exec('BEGIN');
    try {
      db.prepare('UPDATE orders SET status = ?, updated_at = ? WHERE id = ?').run(transition.next, now, ord.id);
      db.prepare('INSERT INTO order_events (id, order_id, status, note, created_at) VALUES (?, ?, ?, ?, ?)').run(
        uuidv4(),
        ord.id,
        transition.next,
        transition.note,
        now
      );
      db.exec('COMMIT');
      updatedCount++;
      orderEventBus.emit(`order:${ord.id}`, {
        order_id: ord.id,
        user_id: ord.user_id,
        status: transition.next,
        note: transition.note,
        created_at: now,
      });
    } catch (err) {
      db.exec('ROLLBACK');
      console.error('Order simulator error:', err);
    }
  }

  return updatedCount;
}

export function startOrderSimulator(db: DatabaseSync): void {
  if (simulatorTimer) return;
  const intervalMs = Math.max(1000, config.orderSimulatorIntervalMs);
  simulatorTimer = setInterval(() => {
    try {
      advanceOrdersOnce(db);
    } catch (err) {
      console.error('Order simulator tick failed:', err);
    }
  }, intervalMs);
  simulatorTimer.unref();
}

export function stopOrderSimulator(): void {
  if (simulatorTimer) {
    clearInterval(simulatorTimer);
    simulatorTimer = null;
  }
}
