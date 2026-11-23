import { z } from 'zod';
import { positiveMoney, optionalText, optionalIsoDate, tenderMethod } from '../../shared/validation/common';

export const createExpenseSchema = z.object({
  body: z.object({
    category: z.string().trim().min(1, 'Category is required').max(100),
    amount: positiveMoney(),
    paymentMethod: tenderMethod(),
    expenseDate: optionalIsoDate(),
    recipientName: optionalText(150),
    notes: optionalText(500),
  }),
});
