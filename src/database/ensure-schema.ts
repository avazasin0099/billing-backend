import { DataTypes, Sequelize } from 'sequelize';
import { logger } from '../config/logger';
import { Shop } from './models/shop.model';
import { SHOP_IMAGE_KEYS, shopImageVersions } from '../shared/constants';

/**
 * Small, additive, idempotent schema upgrades applied on startup, so an existing database
 * picks up new nullable columns without running a full `sync({ alter: true })` (which rewrites
 * every table). Only ever ADD nullable columns here — never drop or change existing ones.
 */
const ADDITIVE_COLUMNS: Array<{ table: string; column: string; definition: any }> = [
  // Per-line bill detail: model no., IMEI, serial no., warranty, etc.
  { table: 'invoice_lines', column: 'description', definition: { type: DataTypes.TEXT, allowNull: true } },
  // Sales returns track how much of each line has already been returned.
  {
    table: 'invoice_lines',
    column: 'returned_quantity',
    definition: { type: DataTypes.DECIMAL(14, 4), allowNull: true, defaultValue: 0 },
  },
  // Bill images (logo, stamp, signature), kept out of the settings JSON.
  { table: 'shops', column: 'invoice_images', definition: { type: DataTypes.JSON, allowNull: true } },
];

export async function ensureSchemaUpgrades(sequelize: Sequelize): Promise<void> {
  const qi = sequelize.getQueryInterface();
  for (const { table, column, definition } of ADDITIVE_COLUMNS) {
    let columns: Record<string, unknown>;
    try {
      columns = await qi.describeTable(table);
    } catch {
      continue; // table not created yet (fresh DB) — sync/migrate will create it with the column
    }
    if (!(column in columns)) {
      await qi.addColumn(table, column, definition);
      logger.info(`Schema upgrade: added ${table}.${column}`);
    }
  }
  await moveShopImagesOutOfSettings();
}

/**
 * Older versions kept the shop logo inside the settings JSON. Move any image found there into
 * the `invoice_images` column, so settings stay small. Idempotent: a no-op once moved.
 */
export async function moveShopImagesOutOfSettings(): Promise<void> {
  // Fresh database: the shops table is created later by sync/migrate. Nothing to move.
  try {
    const columns = await Shop.sequelize!.getQueryInterface().describeTable('shops');
    if (!('invoice_images' in columns)) return;
  } catch {
    return;
  }
  // Settings only (small once moved); the image column is read just for shops that need it.
  const shops = await Shop.unscoped().findAll({ attributes: ['id', 'settings'] });
  for (const { id, settings: current } of shops) {
    if (!SHOP_IMAGE_KEYS.some((key) => current && key in current)) continue;
    // One shop failing must not stop the server: log it and carry on (retried on next start,
    // and on that shop's next settings save).
    try {
      const shop = await Shop.unscoped().findByPk(id);
      if (!shop) continue;
      const settings: Record<string, any> = { ...(shop.settings || {}) };
      const images: Record<string, string> = { ...(shop.invoiceImages || {}) };
      for (const key of SHOP_IMAGE_KEYS) {
        if (!(key in settings)) continue;
        if (settings[key] && !images[key]) images[key] = settings[key];
        delete settings[key];
      }
      settings.invoiceImageVersions = shopImageVersions(images);
      await shop.update({ settings, invoiceImages: images });
      logger.info(`Schema upgrade: moved bill images out of settings for shop ${id}`);
    } catch (err: any) {
      logger.error(`Schema upgrade: could not move bill images for shop ${id}: ${err?.message || err}`);
    }
  }
}
