import type { FastifyInstance } from "fastify";
import {
  DEFAULT_CAPTURE_FOLDER,
  titleForCapture,
  writeCapture,
} from "../capture.js";
import type { ServeConfig } from "../config.js";
import type { CaptureJournal } from "../journal.js";
import { parseCaptureInput } from "../validate.js";

export interface CaptureRouteDeps {
  readonly config: ServeConfig;
  readonly journal: CaptureJournal;
}

export function registerCaptureRoutes(
  app: FastifyInstance,
  deps: CaptureRouteDeps,
): void {
  app.post("/api/captures", async (request, reply) => {
    const input = parseCaptureInput(request.body);
    if (!input.ok) return reply.code(400).send({ error: input.error });

    // Idempotent replay: a retried POST with a known client id returns the
    // original result instead of writing a second note.
    const replay = deps.journal.lookup(input.value.id);
    if (replay) return { id: replay.id, status: "written", file: replay.file };

    const file = await writeCapture(deps.config.vaultRoot, deps.journal, {
      id: input.value.id,
      title: titleForCapture(input.value),
      text: input.value.text,
      folder: input.value.folder ?? DEFAULT_CAPTURE_FOLDER,
    });
    return { id: input.value.id, status: "written", file };
  });
}
