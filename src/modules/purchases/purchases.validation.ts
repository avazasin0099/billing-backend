import { z } from 'zod';
import {
  money,
  percent,
  positiveQty,
  uuid,
  optionalText,
  optionalIsoDate,
  tenderMethod,
  uuidParams,
} from '../../shared/validation/common';

const purchaseLine = z.object({
  itemId: uuid(),
  quantity: positiveQty(),
  unitCost: money(),
  gstRate: percent().optional(),
  batchNumber: optionalText(50),
  expiryDate: optionalIsoDate(),
});

const purchaseFields = {
  supplierInvoiceNumber: optionalText(50),
  purchaseDate: optionalIsoDate(),
  notes: optionalText(500),
  paidAmount: money().optional(),
  paymentMethod: tenderMethod().optional(),
  transactionReference: optionalText(100),
};

export const createPurchaseSchema = z.object({
  body: z.object({
    supplierId: uuid(),
    items: z.array(purchaseLine).min(1, 'Purchase must include at least one item').max(500),
    ...purchaseFields,
  }),
});

export const updatePurchaseSchema = z.object({
  params: uuidParams,
  body: z.object({
    supplierId: uuid().optional(),
    items: z.array(purchaseLine).min(1, 'Purchase must include at least one item').max(500).optional(),
    ...purchaseFields,
  }),
});

export const purchaseIdSchema = z.object({ params: uuidParams });
