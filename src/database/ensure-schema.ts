import { DataTypes, Sequelize } from 'sequelize';
import { logger } from '../config/logger';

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
}
