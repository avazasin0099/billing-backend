import { z } from 'zod';
import { positiveMoney, optionalUuid, optionalText, tenderMethod } from '../../shared/validation/common';

export const recordPaymentSchema = z.object({
  body: z
    .object({
      invoiceId: optionalUuid(),
      customerId: optionalUuid(),
      paymentMethod: tenderMethod(),
      amount: positiveMoney(),
      transactionReference: optionalText(100),
      notes: optionalText(500),
    })
    .refine((b) => b.invoiceId || b.customerId, {
      message: 'A payment must be linked to an invoice or a customer',
      path: ['customerId'],
    }),
});
