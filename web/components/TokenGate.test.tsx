import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TokenGate } from "./TokenGate";

describe("TokenGate", () => {
  it("exchanges a pasted token and signals ready", async () => {
    const exchange = vi.fn().mockResolvedValue(undefined);
    const onReady = vi.fn();
    render(<TokenGate exchange={exchange} onReady={onReady} />);

    fireEvent.change(screen.getByLabelText("Access token"), {
      target: { value: "secret-token" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));

    await waitFor(() => expect(exchange).toHaveBeenCalledWith("secret-token"));
    await waitFor(() => expect(onReady).toHaveBeenCalled());
  });

  it("shows an error for a rejected token", async () => {
    const exchange = vi.fn().mockRejectedValue(new Error("401"));
    render(<TokenGate exchange={exchange} onReady={vi.fn()} />);

    fireEvent.change(screen.getByLabelText("Access token"), {
      target: { value: "wrong" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Unlock" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("didn't work");
  });

  it("auto-exchanges a token from the URL query", async () => {
    window.history.replaceState(null, "", "/?token=url-token");
    const exchange = vi.fn().mockResolvedValue(undefined);
    const onReady = vi.fn();
    render(<TokenGate exchange={exchange} onReady={onReady} />);

    await waitFor(() => expect(exchange).toHaveBeenCalledWith("url-token"));
    await waitFor(() => expect(onReady).toHaveBeenCalled());
    expect(window.location.search).toBe("");
    window.history.replaceState(null, "", "/");
  });
});
