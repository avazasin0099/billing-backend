import { z } from 'zod';
import { InvoiceType, PaymentMethod } from '../../shared/constants';
import {
  money,
  positiveQty,
  uuid,
  optionalUuid,
  optionalText,
  optionalIsoDate,
  stateCode,
  uuidParams,
} from '../../shared/validation/common';

/** Body of POST /invoices — also used to validate queued offline (sync) invoices. */
export const createInvoiceBody = z.object({
  customerId: optionalUuid(),
  invoiceType: z.nativeEnum(InvoiceType).optional(),
  invoiceDate: optionalIsoDate(),
  dueDate: optionalIsoDate(),
  placeOfSupplyStateCode: stateCode().optional(),
  notes: optionalText(500),
  roundOff: z.boolean().optional(),
  idempotencyKey: z.string().trim().min(1).max(100).optional(),
  overrideCreditLimit: z.boolean().optional(),
  items: z
    .array(
      z.object({
        itemId: uuid(),
        quantity: positiveQty(),
        unitPrice: money().optional(),
        discountAmount: money().optional(),
        /** Printed under the item on the bill: model no., IMEI, serial no., warranty… */
        description: optionalText(500),
      })
    )
    .min(1, 'Invoice must contain at least one item')
    .max(500, 'Too many lines on one invoice'),
  payments: z
    .array(
      z.object({
        // CREDIT is accepted here for backward compatibility; the service ignores it as a tender.
        paymentMethod: z.nativeEnum(PaymentMethod),
        amount: money(),
        transactionReference: optionalText(100),
        notes: optionalText(255),
      })
    )
    .max(10, 'Too many payment tenders')
    .optional(),
});

export const createInvoiceSchema = z.object({ body: createInvoiceBody });

export const createReturnSchema = z.object({
  params: uuidParams,
  body: z.object({
    items: z
      .array(
        z.object({
          itemId: uuid(),
          quantity: positiveQty(),
          reason: optionalText(255),
        })
      )
      .min(1, 'Select at least one item to return')
      .max(500),
    refundMode: z.enum(['CASH', 'LEDGER_CREDIT']),
    reason: optionalText(255),
    notes: optionalText(500),
  }),
});
