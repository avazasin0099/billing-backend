import { v5 as uuidv5, validate as isUuid } from 'uuid';
import { SyncEvent, SyncConflict, Item, User } from '../../database/associations';
import { BillingService } from '../billing/billing.service';
import { logger } from '../../config/logger';
import { UserRole } from '../../shared/constants';
import { createInvoiceBody } from '../billing/billing.validation';

export interface ClientSyncEventDto {
  id: string; // client generated id (UUID for new clients; legacy clients sent "off-<ts>-<rand>")
  eventType: string; // 'CREATE_INVOICE'
  entityName: string;
  entityId: string;
  payload: any;
  schemaVersion?: number;
}

// Fixed namespace for deriving deterministic UUIDs from non-UUID client identifiers.
const SYNC_ID_NAMESPACE = '6f1c2d3e-8a4b-4c5d-9e6f-7a8b9c0d1e2f';

/**
 * SyncEvent.id / deviceId / SyncConflict.syncEventId are UUID columns (Postgres enforces this).
 * Older clients send ids like "off-1712345678-abc12" and deviceId "browser-client". Map any
 * non-UUID value to a deterministic UUIDv5 scoped to the shop, so the same client id always
 * maps to the same row (idempotent) and ids from different shops can never collide.
 */
const toServerUuid = (shopId: string, raw: string): string =>
  isUuid(raw) ? raw : uuidv5(`${shopId}:${raw}`, SYNC_ID_NAMESPACE);

export class SyncService {
  public static async processSyncEvents(
    shopId: string,
    rawDeviceId: string,
    userId: string,
    events: ClientSyncEventDto[]
  ) {
    const results: { id: string; status: string; error?: string }[] = [];

    const syncUser = await User.findByPk(userId);
    const syncUserRole = (syncUser?.role as UserRole) || UserRole.CASHIER;
    const isManagerial = syncUserRole === UserRole.OWNER || syncUserRole === UserRole.MANAGER;
    const deviceId = toServerUuid(shopId, rawDeviceId || 'unknown-device');

    for (const eventDto of events) {
      // Results always echo the CLIENT id so the device can match them to its queue.
      const clientId = String(eventDto?.id || '');
      if (!clientId) {
        results.push({ id: clientId, status: 'FAILED', error: 'Event id is required' });
        continue;
      }

      // Every event is isolated: one bad event must never abort the rest of the batch.
      let syncRecord: SyncEvent | null = null;
      try {
        const serverId = toServerUuid(shopId, clientId);

        // 1. Idempotency: a PROCESSED event is never re-run. A FAILED one is retried, since the
        //    cause (e.g. a missing customer, a transient DB error) may have been fixed. Re-running
        //    is safe because invoice creation is itself idempotent on the event's idempotencyKey.
        syncRecord = await SyncEvent.findOne({ where: { id: serverId, shopId } });
        if (syncRecord && syncRecord.status === 'PROCESSED') {
          results.push({ id: clientId, status: 'PROCESSED' });
          continue;
        }

        if (!syncRecord) {
          syncRecord = await SyncEvent.create({
            id: serverId,
            shopId,
            deviceId,
            eventType: String(eventDto.eventType || 'UNKNOWN').slice(0, 50),
            entityName: String(eventDto.entityName || 'Unknown').slice(0, 50),
            entityId: clientId,
            payload: eventDto.payload,
            schemaVersion: eventDto.schemaVersion || 1,
            status: 'PENDING',
          });
        } else {
          syncRecord.status = 'PENDING';
          syncRecord.errorMessage = undefined;
          syncRecord.payload = eventDto.payload;
          await syncRecord.save();
        }

        if (eventDto.eventType !== 'CREATE_INVOICE') {
          throw new Error(`Unknown event type: ${eventDto.eventType}`);
        }

        // Offline bills get exactly the same input validation as live POST /invoices.
        const parsed = createInvoiceBody.safeParse(eventDto.payload || {});
        if (!parsed.success) {
          const detail = parsed.error.errors.map((e) => `${e.path.join('.') || 'payload'}: ${e.message}`).join('; ');
          throw new Error(`Invalid offline invoice — ${detail}`);
        }
        const payload = parsed.data;
        const reqItems = payload.items;
        const itemIds = reqItems.map((i) => i.itemId).filter(Boolean);
        const items = itemIds.length ? await Item.findAll({ where: { id: itemIds, shopId } }) : [];

        // Total requested qty per item (a cart may contain the same item on several lines).
        const qtyByItem = new Map<string, number>();
        for (const r of reqItems) {
          qtyByItem.set(r.itemId, (qtyByItem.get(r.itemId) || 0) + Number(r.quantity || 0));
        }

        for (const item of items) {
          const requested = qtyByItem.get(item.id) || 0;
          if (Number(item.currentStock) < requested) {
            await SyncConflict.create({
              syncEventId: syncRecord.id,
              shopId,
              conflictType: 'INSUFFICIENT_STOCK_OFFLINE_OVERDRAFT',
              clientPayload: payload,
              serverState: { currentStock: item.currentStock, itemName: item.name },
              resolutionStatus: 'OPEN',
              resolutionNotes: `Offline invoice sold ${requested} units while server stock had ${item.currentStock}. Stock went negative.`,
            });
          }

          // SECURITY: only OWNER/MANAGER may change prices. A cashier's offline bill was already
          // handed to the customer, so we still persist it at the price charged, but every
          // deviation from the catalog price is flagged as an OPEN conflict for manager review
          // (instead of silently trusting whatever price the client sends).
          if (!isManagerial) {
            const catalogPrice = Number(item.sellingPrice);
            const overridden = reqItems.filter(
              (r) =>
                r.itemId === item.id &&
                r.unitPrice !== undefined &&
                Math.abs(Number(r.unitPrice) - catalogPrice) > 0.009
            );
            for (const r of overridden) {
              await SyncConflict.create({
                syncEventId: syncRecord.id,
                shopId,
                conflictType: 'PRICE_OVERRIDE_BY_CASHIER',
                clientPayload: payload,
                serverState: { catalogPrice, chargedPrice: Number(r.unitPrice), itemName: item.name, userId },
                resolutionStatus: 'OPEN',
                resolutionNotes: `Offline bill by ${syncUser?.name || userId} (${syncUserRole}) charged ₹${r.unitPrice} for "${item.name}" (catalog ₹${catalogPrice}). Review required.`,
              });
            }
          }
        }

        // The customer already left with this bill, so it MUST persist: allow negative stock
        // (logged above) and keep the price captured at sale time (overrides flagged above).
        // Idempotent on the client event id, so a retry after a partial failure never double-posts.
        await BillingService.createInvoice(
          shopId,
          userId,
          { ...payload, idempotencyKey: payload.idempotencyKey || clientId },
          syncUserRole,
          { allowNegativeStock: true, trustClientPrice: true }
        );

        syncRecord.status = 'PROCESSED';
        syncRecord.processedAt = new Date();
        await syncRecord.save();
        results.push({ id: clientId, status: 'PROCESSED' });
      } catch (err: any) {
        logger.error(`Failed to process sync event ${clientId}:`, err);
        const message = err?.message || 'Sync processing failed';
        if (syncRecord) {
          try {
            syncRecord.status = 'FAILED';
            syncRecord.errorMessage = message;
            await syncRecord.save();
          } catch (saveErr) {
            logger.error(`Could not mark sync event ${clientId} as FAILED:`, saveErr);
          }
        }
        results.push({ id: clientId, status: 'FAILED', error: message });
      }
    }

    return { processedCount: results.length, results };
  }

  public static async getConflicts(shopId: string) {
    return await SyncConflict.findAll({
      where: { shopId },
      order: [['createdAt', 'DESC']],
    });
  }
}
