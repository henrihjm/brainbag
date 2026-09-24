import type { FastifyInstance } from "fastify";
import type { ServeConfig } from "../config.js";
import { listNotes, readNote } from "../vault.js";

export interface NoteRouteDeps {
  readonly config: ServeConfig;
}

export function registerNoteRoutes(
  app: FastifyInstance,
  deps: NoteRouteDeps,
): void {
  app.get("/api/notes", async (): Promise<ReturnType<typeof listNotes>> => {
    return listNotes(deps.config.vaultRoot);
  });

  app.get<{ Params: { "*": string } }>(
    "/api/notes/*",
    async (request, reply) => {
      let notePath: string;
      try {
        notePath = decodeURIComponent(request.params["*"]);
      } catch {
        return reply
          .code(400)
          .send({ error: "note path is not a valid URI component" });
      }
      const note = await readNote(deps.config.vaultRoot, notePath);
      if (!note) return reply.code(404).send({ error: "note not found" });
      return note;
    },
  );
}
