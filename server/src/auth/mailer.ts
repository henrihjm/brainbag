/**
 * Sign-in code delivery — spec (art_bnlQPtx5): SMTP is optional.
 *
 * When `SMTP_HOST` and `SMTP_FROM` are configured, codes are emailed through
 * the relay. Without them, the code prints to the server log — the documented
 * single-operator mode: honest for one person's instance, never for a
 * multi-user one (the runbook must say so).
 */

export interface Mailer {
  /** Deliver a sign-in code to an email address. */
  send(email: string, code: string): Promise<void>;
  /** Transport name — tests and logs identify which path delivered. */
  readonly transport: 'log' | 'smtp';
}

export interface SmtpConfig {
  host: string;
  port: number;
  user?: string;
  pass?: string;
  from: string;
}

/**
 * Read the optional SMTP relay from the environment. Returns null when
 * unconfigured — the operator's signal that the log fallback applies.
 * A malformed SMTP_PORT throws: a silently misdirected email is worse than a
 * loud boot failure.
 */
export function readSmtpConfig(
  env: Record<string, string | undefined> = process.env,
): SmtpConfig | null {
  const host = env.SMTP_HOST?.trim();
  const from = env.SMTP_FROM?.trim();
  if (!host || !from) return null;
  const port = Number(env.SMTP_PORT ?? '587');
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`SMTP_PORT is not a valid port: ${String(env.SMTP_PORT)}`);
  }
  return {
    host,
    port,
    user: env.SMTP_USER?.trim() || undefined,
    pass: env.SMTP_PASS,
    from,
  };
}

/** The SMTP-less fallback: the code goes to the server log, where the operator reads it. */
export function logMailer(): Mailer {
  return {
    transport: 'log',
    async send(email, code) {
      console.log(
        `[auth] SMTP not configured — sign-in code for ${email}: ${code} ` +
          '(single-use, expires in 15 minutes)',
      );
    },
  };
}

export function smtpMailer(config: SmtpConfig): Mailer {
  return {
    transport: 'smtp',
    async send(email, code) {
      const nodemailer = (await import('nodemailer')).default;
      const transport = nodemailer.createTransport({
        host: config.host,
        port: config.port,
        secure: config.port === 465,
        auth: config.user
          ? { user: config.user, pass: config.pass ?? '' }
          : undefined,
      });
      await transport.sendMail({
        from: config.from,
        to: email,
        subject: 'Your brainbag sign-in code',
        text:
          `Your sign-in code is ${code}. ` +
          'It is single-use and expires in 15 minutes. ' +
          'If you did not request it, ignore this email.',
      });
    },
  };
}

export function createMailer(env: NodeJS.ProcessEnv = process.env): Mailer {
  const config = readSmtpConfig(env);
  return config ? smtpMailer(config) : logMailer();
}
