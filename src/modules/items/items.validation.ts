import { z } from 'zod';
import { money, percent, nonNegativeQty, optionalUuid, optionalText, uuidParams } from '../../shared/validation/common';

const itemFields = {
  sku: optionalText(64),
  barcode: optionalText(64),
  hsnCode: z
    .union([z.string().trim().regex(/^[0-9]{4,8}$/, 'HSN/SAC must be 4–8 digits'), z.literal('')])
    .optional(),
  category: optionalText(100),
  mrp: money().optional(),
  isTaxInclusive: z.boolean().optional(),
  gstRate: percent().optional(),
  cessRate: percent().optional(),
  reorderLevel: nonNegativeQty().optional(),
  trackBatches: z.boolean().optional(),
  taxCategoryId: optionalUuid(),
  unitId: optionalUuid(),
  imageUrl: optionalText(2000),
};

export const createItemSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Item name is required').max(200),
    purchasePrice: money(),
    sellingPrice: money(),
    openingStock: nonNegativeQty().optional(),
    ...itemFields,
  }),
});

export const updateItemSchema = z.object({
  params: uuidParams,
  body: z.object({
    name: z.string().trim().min(1).max(200).optional(),
    purchasePrice: money().optional(),
    sellingPrice: money().optional(),
    isActive: z.boolean().optional(),
    ...itemFields,
  }),
});

export const importItemsSchema = z.object({
  body: z.object({
    // Rows are validated one-by-one by the service (bad rows are reported, not fatal).
    items: z.array(z.record(z.any())).min(1, 'No rows to import').max(2000, 'Import at most 2000 rows at a time'),
  }),
});
