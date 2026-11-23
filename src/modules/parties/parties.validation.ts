import { z } from 'zod';
import {
  money,
  optionalText,
  optionalEmail,
  optionalPhone,
  optionalGstin,
  stateCode,
  uuidParams,
} from '../../shared/validation/common';

const partyFields = {
  phone: optionalPhone(),
  email: optionalEmail(),
  gstin: optionalGstin(),
  state: optionalText(100),
  stateCode: stateCode().optional(),
};

/** A GSTIN's first two digits are the registrant's state code — they must agree. */
const gstinMatchesState = (b: { gstin?: string; stateCode?: string }) =>
  !b.gstin || !b.stateCode || b.gstin.slice(0, 2) === b.stateCode;
const gstinStateMessage = { message: "GSTIN's first two digits must match the state code", path: ['gstin'] };

// Opening balance may be negative (an advance the party already holds with us).
const openingBalance = z.coerce.number().finite().min(-100_000_000).max(100_000_000).optional();

export const createCustomerSchema = z.object({
  body: z
    .object({
      name: z.string().trim().min(1, 'Customer name is required').max(200),
      billingAddress: optionalText(500),
      creditLimit: money().optional(),
      openingBalance,
      ...partyFields,
    })
    .refine(gstinMatchesState, gstinStateMessage),
});

export const updateCustomerSchema = z.object({
  params: uuidParams,
  body: z
    .object({
      name: z.string().trim().min(1).max(200).optional(),
      billingAddress: optionalText(500),
      creditLimit: money().optional(),
      ...partyFields,
    })
    .refine(gstinMatchesState, gstinStateMessage),
});

export const createSupplierSchema = z.object({
  body: z
    .object({
      name: z.string().trim().min(1, 'Supplier name is required').max(200),
      companyName: optionalText(200),
      address: optionalText(500),
      openingBalance,
      ...partyFields,
    })
    .refine(gstinMatchesState, gstinStateMessage),
});

export const updateSupplierSchema = z.object({
  params: uuidParams,
  body: z
    .object({
      name: z.string().trim().min(1).max(200).optional(),
      companyName: optionalText(200),
      address: optionalText(500),
      ...partyFields,
    })
    .refine(gstinMatchesState, gstinStateMessage),
});

export const partyIdSchema = z.object({ params: uuidParams });
