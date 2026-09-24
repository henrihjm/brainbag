import { getDb } from '@/db/client';
import { createDeviceHandlers } from '@/auth/device-handlers';

const handlers = createDeviceHandlers({ db: getDb() });

export const GET = handlers.listDevices;
export const POST = handlers.createDevice;
