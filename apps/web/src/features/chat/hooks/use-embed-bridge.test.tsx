import { type HelpwrenClient } from "@helpwren/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, render } from "@testing-library/react";
import { type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HelpwrenProvider } from "@/lib/helpwren-context";

import { resetChatStore, useSigningIn } from "../store/chat-store";
import { useEmbedBridge } from "./use-embed-bridge";

// The chat inside an app's web view: the app hears it through `ReactNativeWebView`, and speaks
// with messages that have no source or origin.
const identify = vi.fn();
const getClient = () =>
  ({
    sessions: { identify, current: () => Promise.resolve(null), reset: vi.fn() },
  }) as unknown as HelpwrenClient;

function Bridge() {
  useEmbedBridge({ count: 0, latest: undefined });
  return <output>{useSigningIn() ? "signing in" : "settled"}</output>;
}

function wrap(children: ReactNode) {
  return (
    <QueryClientProvider client={new QueryClient()}>
      <HelpwrenProvider getClient={getClient}>{children}</HelpwrenProvider>
    </QueryClientProvider>
  );
}

function fromApp(data: object) {
  act(() => {
    window.dispatchEvent(new MessageEvent("message", { data: { channel: "helpwren", ...data } }));
  });
}

const shown = () => document.querySelector("output")?.textContent;

beforeEach(() => {
  resetChatStore();
  identify.mockReset();
  window.ReactNativeWebView = { postMessage: vi.fn() };
});

afterEach(() => {
  delete window.ReactNativeWebView;
  vi.useRealTimers();
});

describe("useEmbedBridge signing in", () => {
  it("waits from an app's word that it vouches for a user until the token is checked", async () => {
    let accept: (value: unknown) => void = () => undefined;
    identify.mockReturnValue(
      new Promise((resolve) => {
        accept = resolve;
      }),
    );
    render(wrap(<Bridge />));
    expect(shown()).toBe("settled");

    fromApp({ type: "hello", identified: true });
    expect(shown()).toBe("signing in");

    fromApp({ type: "identify", token: "token" });
    expect(shown()).toBe("signing in");

    await act(async () => {
      accept({ ok: true });
      await Promise.resolve();
    });
    await vi.waitFor(() => {
      expect(shown()).toBe("settled");
    });
  });

  it("does not wait for an app that vouches for nobody", () => {
    render(wrap(<Bridge />));
    fromApp({ type: "hello" });
    expect(shown()).toBe("settled");
  });

  it("stops waiting when the token never comes", () => {
    vi.useFakeTimers();
    render(wrap(<Bridge />));
    fromApp({ type: "hello", identified: true });
    expect(shown()).toBe("signing in");
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(shown()).toBe("settled");
  });
});
