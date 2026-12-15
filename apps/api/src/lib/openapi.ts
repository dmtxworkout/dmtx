import { OpenAPIHono } from '@hono/zod-openapi';
import { zodToOpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { blockGroupInputSchema, blockGroupSchema } from '@dmtx/schemas';
import type { AppEnv } from '../context';

// The two recursive schemas (a block group holds groups) get a component name
// here, on their own instances: the document then points at `$ref`s instead of
// expanding group inside group without end (GET /doc overflowed the stack).
// Done here rather than in @dmtx/schemas, which knows nothing of OpenAPI.
zodToOpenAPIRegistry.add(blockGroupSchema, { _internal: { refId: 'BlockGroup' } });
zodToOpenAPIRegistry.add(blockGroupInputSchema, { _internal: { refId: 'BlockGroupInput' } });

/**
 * Factory for an OpenAPIHono app wired with a default validation hook that
 * returns a consistent 422 payload on invalid input.
 */
export function createApp() {
  return new OpenAPIHono<AppEnv>({
    defaultHook: (result, c) => {
      if (!result.success) {
        return c.json(
          { error: 'Datos inválidos', issues: result.error.issues },
          422,
        );
      }
    },
  });
}
