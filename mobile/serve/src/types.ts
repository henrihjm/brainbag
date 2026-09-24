/**
 * Watcher state as seen from the supervised basic-memory child. The child's
 * uvicorn port only accepts connections after its lifespan (migrations +
 * initial indexing) completes, so "up" implies the watcher is running.
 */
export type WatcherState = "starting" | "up" | "down";
