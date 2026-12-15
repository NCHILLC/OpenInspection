// Reuse a photo in a second place ("From this inspection" in the editor's
// add-media chooser): copy its stored files (original, crop, markup) under a
// new media id and return the new keys. The editor adds the copy to the
// target item or defect through the collaboration doc.
import { createRoute, z } from '@hono/zod-openapi';
import { createApiRouter } from '../../lib/openapi-router';
import { requireRole } from '../../lib/middleware/rbac';
import { createApiResponseSchema } from '../../lib/validations/shared.schema';
import { CopyPhotoSchema } from '../../lib/validations/inspection.schema';
import { withMcpMetadata } from '../../lib/route-metadata-standards';

const photoCopyRoute = createRoute(withMcpMetadata({
    method: 'post',
    path:   '/{id}/photos/copy',
    tags: ["inspections"],
    summary: 'Copy a photo already on the inspection so it can be added to another item or defect',
    middleware: [requireRole('owner', 'manager', 'inspector')] as const,
    request: {
        params: z.object({ id: z.string().trim().min(1).describe('Inspection id the photo belongs to.') }),
        body: { content: { 'application/json': { schema: CopyPhotoSchema } } },
    },
    responses: {
        200: {
            content: { 'application/json': { schema: createApiResponseSchema(CopyPhotoSchema) } },
            description: 'The keys of the new copy',
        },
    },
    operationId: "copyInspectionPhoto",
    description: "Copies a photo's stored files (original, crop and markup) in this inspection's photos folder to new files, and returns their keys. The copy is independent: deleting or editing it leaves the original as it was.",
}, { scopes: ['write'], tier: 'extended' }));

const photoCopyRoutes = createApiRouter()
    .openapi(photoCopyRoute, async (c) => {
        const { id } = c.req.valid('param');
        const data = await c.var.services.inspection.copyPhoto(id, c.get('tenantId'), c.req.valid('json'));
        return c.json({ success: true as const, data }, 200);
    });

export default photoCopyRoutes;
