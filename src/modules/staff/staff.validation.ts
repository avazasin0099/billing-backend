import { z } from 'zod';
import { UserRole } from '../../shared/constants';
import { optionalText, optionalEmail, optionalPhone, optionalGstin } from '../../shared/validation/common';

export const addStaffSchema = z.object({
  body: z.object({
    name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
    email: z.string().trim().email('Invalid email address'),
    phone: optionalPhone(),
    password: z.string().min(6, 'Password must be at least 6 characters').max(128),
    pin: z
      .union([z.string().regex(/^[0-9]{4,6}$/, 'PIN must be 4–6 digits'), z.literal('')])
      .optional()
      .transform((v) => v || undefined),
    role: z.nativeEnum(UserRole),
  }),
});

export const updateSettingsSchema = z.object({
  body: z.object({
    name: z.string().trim().min(1, 'Shop name is required').max(200).optional(),
    phone: optionalText(20),
    email: optionalEmail(),
    address: optionalText(500),
    gstin: optionalGstin(),
    settings: z
      .object({
        thermalPrinterWidth: z.enum(['3inch', '2inch', 'a4']).optional(),
        enableNegativeStock: z.boolean().optional(),
        invoicePrefix: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9-]{1,10}$/, 'Prefix: 1–10 letters, digits or "-"')
          .optional(),
        roundOffTotal: z.boolean().optional(),
        taxInclusiveDefault: z.boolean().optional(),
        // Printed on the A4 invoice.
        invoiceTagline: z.string().trim().max(120).optional(),
        invoiceTerms: z.string().trim().max(1500).optional(),
        // Shop logo as a small, client-resized image data URL ('' removes it).
        invoiceLogo: z
          .union([
            z
              .string()
              .max(400_000, 'Logo image is too large')
              .regex(/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/, 'Logo must be a PNG, JPEG or WebP image'),
            z.literal(''),
          ])
          .optional(),
      })
      .optional(),
  }),
});
