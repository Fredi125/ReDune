import { createContext, useContext, useEffect } from "react";
import type { TabId } from "./detect";

export type IncomingFile = {
  tab: TabId;
  name: string;
  bytes: Uint8Array;
  more?: { name: string; bytes: Uint8Array }[];
  /** The tab that sent it, when a tab sends files to another. */
  from?: TabId;
};
export type OpenIn = (tab: TabId, name: string, bytes: Uint8Array, more?: { name: string; bytes: Uint8Array }[], from?: TabId) => void;

interface RoutedCtx {
  pending: IncomingFile | null;
  clear: () => void;
  /** Auto-detect a file's format and route it to the matching tab. */
  open: (name: string, bytes: Uint8Array) => void;
  /** Send files straight to a given tab (e.g. edited resources to the Game tab). */
  openIn: OpenIn;
}

const Ctx = createContext<RoutedCtx>({ pending: null, clear: () => {}, open: () => {}, openIn: () => {} });
export const RoutedProvider = Ctx.Provider;

/** Returns the global opener (auto-detect + route to the right tab). */
export function useOpen(): (name: string, bytes: Uint8Array) => void {
  return useContext(Ctx).open;
}

/** Returns a sender that delivers a file to a specific tab and switches to it. */
export function useOpenIn(): OpenIn {
  return useContext(Ctx).openIn;
}

/**
 * A tab calls this with its loader; when a file has been routed to this tab
 * (via the global auto-detect opener) it is loaded automatically and cleared.
 */
export function useIncoming(tabId: TabId, onLoad: (name: string, bytes: Uint8Array, from?: TabId) => void): void {
  const { pending, clear } = useContext(Ctx);
  useEffect(() => {
    if (pending && pending.tab === tabId) {
      // Always clear, even if the loader throws, so a bad routed file can't
      // get stuck re-triggering this effect on every render.
      try {
        onLoad(pending.name, pending.bytes, pending.from);
        for (const f of pending.more || []) onLoad(f.name, f.bytes, pending.from);
      } catch (e) {
        console.error("useIncoming load failed", e);
      } finally {
        clear();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending, tabId]);
}
