import type { Context } from 'hono'
import type { z } from 'zod'

import type { AppContext } from './env'

export async function readJson<TSchema extends z.ZodType>(
  c: Context<AppContext>,
  schema: TSchema,
): Promise<{ success: true; data: z.infer<TSchema> } | { success: false; response: Response }> {
  let value: unknown
  try {
    value = await c.req.json()
  } catch (error) {
    if (error instanceof SyntaxError) {
      return {
        success: false,
        response: c.json({ error: 'Request body must be valid JSON.' }, 400),
      }
    }
    throw error
  }

  const parsed = schema.safeParse(value)
  if (!parsed.success) {
    return {
      success: false,
      response: c.json(
        {
          error: 'Request body failed validation.',
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        },
        400,
      ),
    }
  }
  return { success: true, data: parsed.data }
}
