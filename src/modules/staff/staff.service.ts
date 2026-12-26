import { ownerNameOf } from '../../shared/utilities/owner-name';
import bcrypt from 'bcryptjs';
import { User, Shop, UserShopMembership } from '../../database/associations';
import { AppError } from '../../shared/errors/app-error';
import { UserRole, SHOP_IMAGE_KEYS, OWNER_ONLY_SHOP_IMAGE_KEYS, shopImageVersions } from '../../shared/constants';

export class StaffService {
  public static async listStaff(businessId: string, shopId: string) {
    const memberships = await UserShopMembership.findAll({
      where: { shopId },
      include: [
        {
          model: User,
          as: 'user',
          attributes: ['id', 'name', 'email', 'phone', 'role', 'isActive', 'lastLoginAt', 'createdAt'],
        },
      ],
    });

    return memberships.map((m: any) => ({
      membershipId: m.id,
      role: m.role,
      user: m.user,
    }));
  }

  public static async addStaff(
    businessId: string,
    shopId: string,
    data: {
      name: string;
      email: string;
      phone?: string;
      password: string;
      pin?: string;
      role: UserRole;
    }
  ) {
    const existing = await User.findOne({ where: { email: data.email } });
    if (existing) {
      throw AppError.conflict('User with this email already exists');
    }

    const passwordHash = await bcrypt.hash(data.password, 10);
    const pinHash = data.pin ? await bcrypt.hash(data.pin, 10) : undefined;

    const user = await User.create({
      businessId,
      name: data.name,
      email: data.email,
      phone: data.phone,
      passwordHash,
      pinHash,
      role: data.role,
      isActive: true,
    });

    await UserShopMembership.create({
      userId: user.id,
      shopId,
      role: data.role,
      isActive: true,
    });

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
    };
  }

  /**
   * The shop as the settings screen and printed bills see it: the bill images (stored in their
   * own column) are returned inside `settings`, next to the other invoice settings.
   */
  private static async withImages(shop: Shop) {
    const { invoiceImages, ...rest } = shop.toJSON() as Record<string, any>;
    // The owner's name goes on the automatic shop stamp printed on bills.
    const ownerName = await ownerNameOf(rest.businessId);
    return { ...rest, ownerName, settings: { ...(rest.settings || {}), ...(invoiceImages || {}) } };
  }

  public static async getSettings(shopId: string) {
    const shop = await Shop.unscoped().findByPk(shopId);
    if (!shop) throw AppError.notFound('Shop not found');
    return await StaffService.withImages(shop);
  }

  public static async updateSettings(
    shopId: string,
    data: {
      name?: string;
      phone?: string;
      email?: string;
      address?: string;
      gstin?: string;
      settings?: Record<string, any>;
    },
    role?: UserRole | string
  ) {
    const shop = await Shop.unscoped().findByPk(shopId);
    if (!shop) throw AppError.notFound('Shop not found');

    // SECURITY: whitelist editable columns. Passing the raw body to update() let a manager
    // rewrite businessId / stateCode / isActive / code (mass assignment).
    const updates: Record<string, any> = {};
    for (const key of ['name', 'phone', 'email', 'address'] as const) {
      if (data[key] !== undefined) updates[key] = data[key];
    }

    if (data.gstin !== undefined) {
      const gstin = String(data.gstin || '').trim().toUpperCase();
      if (gstin && gstin.slice(0, 2) !== shop.stateCode) {
        throw AppError.badRequest(
          `GSTIN state code ${gstin.slice(0, 2)} does not match the shop's state code ${shop.stateCode}`
        );
      }
      updates.gstin = gstin || null;
    }

    // MERGE settings instead of replacing the JSON blob, so keys the form doesn't send
    // (businessType, taxInclusiveDefault, ...) are preserved. Only known keys are accepted.
    if (data.settings) {
      const allowedSettings = [
        'thermalPrinterWidth',
        'enableNegativeStock',
        'invoicePrefix',
        'roundOffTotal',
        'taxInclusiveDefault',
        'invoiceTagline',
        'invoiceTerms',
      ];
      const merged: Record<string, any> = { ...(shop.settings || {}) };
      for (const key of allowedSettings) {
        if (data.settings[key] !== undefined) merged[key] = data.settings[key];
      }
      for (const key of SHOP_IMAGE_KEYS) delete merged[key]; // images live in invoiceImages
      updates.settings = merged;

      // Bill images go to their own column. The stamp and signature authenticate the shop's
      // tax invoices, so only the owner may change them (others may send them back unchanged,
      // as the settings form does).
      const images: Record<string, string> = { ...(shop.invoiceImages || {}) };
      let imagesChanged = false;
      // An image still inside settings (from before invoiceImages existed) moves across.
      for (const key of SHOP_IMAGE_KEYS) {
        if (shop.settings?.[key] && !images[key]) {
          images[key] = shop.settings[key];
          imagesChanged = true;
        }
      }
      for (const key of SHOP_IMAGE_KEYS) {
        const value = data.settings[key];
        if (value === undefined || value === (images[key] || '')) continue;
        if (OWNER_ONLY_SHOP_IMAGE_KEYS.includes(key) && role !== UserRole.OWNER) {
          throw AppError.forbidden('Only the shop owner can change the stamp or signature');
        }
        if (value) images[key] = value;
        else delete images[key];
        imagesChanged = true;
      }
      if (imagesChanged) {
        updates.invoiceImages = images;
        merged.invoiceImageVersions = shopImageVersions(images);
      }
    }

    await shop.update(updates);
    return await StaffService.withImages(shop);
  }
}
