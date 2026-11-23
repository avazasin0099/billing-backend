import { z } from 'zod';
import { AdjustmentReason } from '../../shared/constants';
import { nonNegativeQty, uuid, optionalText } from '../../shared/validation/common';

export const adjustStockSchema = z.object({
  body: z.object({
    itemId: uuid(),
    physicalQty: nonNegativeQty(),
    reason: z.nativeEnum(AdjustmentReason),
    notes: optionalText(500),
  }),
});
