import { getDb } from '@/db/client';
import { createAuthHandlers } from '@/auth/handlers';
import { createMailer } from '@/auth/mailer';

const handlers = createAuthHandlers({ db: getDb(), mailer: createMailer() });

export const POST = handlers.magicLink;
