import { z } from 'zod';
import { PaymentMethod } from '../constants';

/** Standard 15-char GSTIN: 2-digit state code + 10-char PAN + entity digit + 'Z' + checksum. */
export const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

// Upper bound for any single monetary value / quantity (₹10 crore / 10 lakh units) — blocks
// absurd or overflowing inputs without constraining real retail use.
const MAX_MONEY = 100_000_000;
const MAX_QTY = 1_000_000;

/** Non-negative, finite amount (accepts numeric strings). */
export const money = () => z.coerce.number().finite().min(0).max(MAX_MONEY);
/** Strictly positive, finite amount. */
export const positiveMoney = () => z.coerce.number().finite().gt(0).max(MAX_MONEY);
/** Strictly positive quantity (decimals allowed for loose goods, e.g. 2.5 kg). */
export const positiveQty = () => z.coerce.number().finite().gt(0).max(MAX_QTY);
/** Non-negative quantity. */
export const nonNegativeQty = () => z.coerce.number().finite().min(0).max(MAX_QTY);
/** Percentage 0–100. */
export const percent = () => z.coerce.number().finite().min(0).max(100);

export const uuid = () => z.string().uuid('Must be a valid id');

/** Optional UUID that also accepts '' / null from forms and normalises them to undefined. */
export const optionalUuid = () =>
  z
    .union([z.string().uuid('Must be a valid id'), z.literal(''), z.null()])
    .optional()
    .transform((v) => v || undefined);

/** Optional trimmed string with a max length ('' allowed). */
export const optionalText = (max = 255) => z.string().trim().max(max).optional();

/** YYYY-MM-DD calendar date. */
export const isoDate = () =>
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD')
    .refine((s) => !Number.isNaN(Date.parse(s)), 'Invalid date');

export const optionalIsoDate = () =>
  z
    .union([isoDate(), z.literal(''), z.null()])
    .optional()
    .transform((v) => v || undefined);

export const stateCode = () => z.string().regex(/^[0-9]{2}$/, 'State code must be 2 digits');

/** Optional GSTIN; '' clears it. Upper-cased before validation. */
export const optionalGstin = () =>
  z
    .union([z.string().trim().toUpperCase().pipe(z.string().regex(GSTIN_REGEX, 'Invalid GSTIN format')), z.literal('')])
    .optional();

/** Optional email; '' allowed (field left blank). */
export const optionalEmail = () =>
  z.union([z.string().trim().email('Invalid email address'), z.literal('')]).optional();

/** Optional phone: '' or 6–20 chars of digits, spaces, '+' or '-' (mobiles and landlines like 022-24381122). */
export const optionalPhone = () =>
  z
    .union([
      z
        .string()
        .trim()
        .regex(/^\+?[0-9][0-9\s-]{4,18}[0-9]$/, 'Enter a valid phone number'),
      z.literal(''),
    ])
    .optional();

/** Payment methods that represent money actually received or paid (CREDIT is a ledger balance, not a tender). */
export const tenderMethod = () =>
  z.nativeEnum(PaymentMethod).refine((m) => m !== PaymentMethod.CREDIT, {
    message: 'CREDIT is not a payment method — leave the balance unpaid instead',
  });

export const uuidParams = z.object({ id: uuid() });
