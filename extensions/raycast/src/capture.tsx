// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 Henri Makivirta

import {
  Action,
  ActionPanel,
  Clipboard,
  Form,
  Toast,
  open,
  openExtensionPreferences,
  showToast,
  showHUD,
  useNavigation,
} from "@raycast/api";
import { useCallback, useEffect, useState } from "react";
import { BmNotFoundDetail } from "./components/BmNotFoundDetail";
import { capture } from "./core/capture";
import { BmNotFoundError, resolveBm } from "./core/resolve";
import { getExtensionPreferences } from "./preferences";

type ResolveState =
  | { status: "resolving" }
  | { status: "ready" }
  | { status: "error"; error: BmNotFoundError };

/** First-ever write downloads the FastEmbed model — surface it instead of a bare hang. */
const COLD_START_TOAST_MS = 4000;

export default function CaptureCommand() {
  const { bmPath, defaultFolder } = getExtensionPreferences();
  const { pop } = useNavigation();
  const [text, setText] = useState("");
  const [folder, setFolder] = useState(defaultFolder);
  const [inlineError, setInlineError] = useState<string>();
  const [resolveState, setResolveState] = useState<ResolveState>({
    status: "resolving",
  });
  const [resolveNonce, setResolveNonce] = useState(0);

  // Resolve once at mount so a missing binary gets the fix-it screen instead of
  // a form that can only fail.
  useEffect(() => {
    let cancelled = false;
    setResolveState({ status: "resolving" });
    resolveBm(bmPath)
      .then(() => {
        if (!cancelled) setResolveState({ status: "ready" });
      })
      .catch((err: unknown) => {
        if (!cancelled && err instanceof BmNotFoundError)
          setResolveState({ status: "error", error: err });
      });
    return () => {
      cancelled = true;
    };
  }, [bmPath, resolveNonce]);

  // Pre-fill from the clipboard when it holds plain text — one keystroke saved
  // on the most common case. Unreadable clipboard never blocks capture.
  useEffect(() => {
    let cancelled = false;
    Clipboard.read()
      .then((content) => {
        if (!cancelled && content.text) setText(content.text);
      })
      .catch(() => {
        // clipboard unreadable — start empty
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSubmit = useCallback(async () => {
    const note = text.trim();
    if (!note) {
      setInlineError("Nothing to file yet — type the thought first.");
      return;
    }
    const firstLine = note.split("\n")[0]?.trim() ?? "";
    if (!firstLine) {
      setInlineError("The first line becomes the title — add one.");
      return;
    }
    const targetFolder = folder.trim() || "inbox";
    setInlineError(undefined);

    let writeSettled = false;
    const coldStartTimer = setTimeout(() => {
      if (writeSettled) return;
      void showToast({
        title: "First capture — downloading the search model (one-time)…",
        message:
          "basic-memory indexes new text on first write; later captures are instant",
      });
    }, COLD_START_TOAST_MS);

    try {
      const bm = await resolveBm(bmPath);
      const result = await capture(bm, note, targetFolder);
      writeSettled = true;
      if (result.action === "conflict") {
        // Never overwrite: a title clash hands the user the existing note.
        await showHUD(
          "A note with this title exists — opening it (nothing was overwritten)",
        );
        try {
          await open(result.file_path);
        } catch {
          void showToast({
            style: Toast.Style.Failure,
            title: "Could not open the existing note",
            message: result.file_path,
          });
        }
      } else {
        await showHUD(
          `${result.action === "updated" ? "Updated" : "Created"} · ${result.permalink}`,
        );
      }
      pop();
    } catch (err) {
      writeSettled = true;
      // A failed run never eats a capture: form stays open, text intact, error inline.
      setInlineError(err instanceof Error ? err.message : String(err));
    } finally {
      clearTimeout(coldStartTimer);
    }
  }, [text, folder, bmPath]);

  if (resolveState.status === "error") {
    return (
      <BmNotFoundDetail
        error={resolveState.error}
        onRetry={() => setResolveNonce((n) => n + 1)}
      />
    );
  }

  return (
    <Form
      isLoading={resolveState.status === "resolving"}
      actions={
        <ActionPanel>
          <Action.SubmitForm
            title="File Note"
            shortcut={{ modifiers: ["cmd"], key: "return" }}
            onSubmit={handleSubmit}
          />
          <Action
            title="Open Extension Preferences"
            onAction={openExtensionPreferences}
          />
        </ActionPanel>
      }
    >
      <Form.TextArea
        id="text"
        title="Note"
        placeholder="First line becomes the title — the rest is the body"
        value={text}
        onChange={setText}
        error={inlineError}
        autoFocus
      />
      <Form.TextField
        id="folder"
        title="Folder"
        value={folder}
        onChange={setFolder}
        placeholder="inbox"
      />
      <Form.Description
        text={`Filed with \`bm tool write-note\` — ⌘↩ to file. A title clash opens the existing note instead of overwriting it.`}
      />
    </Form>
  );
}
