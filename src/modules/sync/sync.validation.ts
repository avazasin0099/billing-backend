import { z } from 'zod';

export const pushEventsSchema = z.object({
  body: z.object({
    deviceId: z.string().trim().max(100).optional(),
    events: z
      .array(
        z.object({
          id: z.string().trim().min(1, 'Event id is required').max(100),
          eventType: z.string().trim().min(1).max(50),
          entityName: z.string().trim().max(50).optional().default('Invoice'),
          entityId: z.string().trim().max(100).optional().default(''),
          payload: z.any(),
          schemaVersion: z.coerce.number().int().min(1).max(100).optional(),
        })
      )
      .max(500, 'Send at most 500 events per batch'),
  }),
});
