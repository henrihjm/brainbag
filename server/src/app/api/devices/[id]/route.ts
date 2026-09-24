import { getDb } from '@/db/client';
import { createDeviceHandlers } from '@/auth/device-handlers';

const handlers = createDeviceHandlers({ db: getDb() });

export async function DELETE(
  req: Request,
  ctx: { params: Promise<{ id: string }> },
): Promise<Response> {
  const { id } = await ctx.params;
  return handlers.revokeDevice(req, id);
}
