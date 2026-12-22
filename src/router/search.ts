import * as z from 'zod/mini';

// TanStack parses numeric query values before validating them. Keep opaque
// identifiers as strings without coercing objects, arrays or unsafe integers.
export const optionalId = z.optional(z.pipe(
  z.union([z.string(), z.int()]),
  z.transform(value => String(value)),
));

export const billingSearchFields = {
  status: z.optional(z.enum(['success', 'cancel', 'pending'])),
  orderId: optionalId,
  planId: optionalId,
};
