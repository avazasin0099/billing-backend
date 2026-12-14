import { DataTypes, Model } from 'sequelize';
import { getSequelize } from '../../config/database';

export class Shop extends Model {
  declare public id: string;
  declare public businessId: string;
  declare public name: string;
  declare public code: string;
  declare public phone?: string;
  declare public email?: string;
  declare public address?: string;
  declare public state: string;
  declare public stateCode: string;
  declare public gstin?: string;
  declare public isActive: boolean;
  declare public settings?: any;
  /** Bill images (logo, stamp, signature) as data URLs. Not loaded unless asked for (see defaultScope). */
  declare public invoiceImages?: Record<string, string> | null;
  declare public readonly createdAt: Date;
  declare public readonly updatedAt: Date;
}

export const initShopModel = () => {
  Shop.init(
    {
      id: {
        type: DataTypes.UUID,
        defaultValue: DataTypes.UUIDV4,
        primaryKey: true,
      },
      businessId: {
        type: DataTypes.UUID,
        allowNull: false,
      },
      name: {
        type: DataTypes.STRING,
        allowNull: false,
      },
      code: {
        type: DataTypes.STRING(20),
        allowNull: false,
      },
      phone: {
        type: DataTypes.STRING(20),
        allowNull: true,
      },
      email: {
        type: DataTypes.STRING,
        allowNull: true,
      },
      address: {
        type: DataTypes.TEXT,
        allowNull: true,
      },
      state: {
        type: DataTypes.STRING,
        allowNull: false,
        defaultValue: 'Maharashtra',
      },
      stateCode: {
        type: DataTypes.STRING(2),
        allowNull: false,
        defaultValue: '27',
      },
      gstin: {
        type: DataTypes.STRING(15),
        allowNull: true,
      },
      isActive: {
        type: DataTypes.BOOLEAN,
        defaultValue: true,
      },
      settings: {
        type: DataTypes.JSON,
        defaultValue: {
          enableNegativeStock: false,
          taxInclusiveDefault: true,
          thermalPrinterWidth: '3inch',
          invoicePrefix: 'INV',
          roundOffTotal: true,
        },
      },
      // Kept out of `settings` (and out of default queries): images are large, and the shop row
      // is read on every request, sale and sign-in.
      invoiceImages: {
        type: DataTypes.JSON,
        allowNull: true,
      },
    },
    {
      sequelize: getSequelize(),
      tableName: 'shops',
      underscored: true,
      timestamps: true,
      // Load the images only where they are needed: Shop.unscoped() in the settings endpoints.
      defaultScope: { attributes: { exclude: ['invoiceImages'] } },
    }
  );
  return Shop;
};
