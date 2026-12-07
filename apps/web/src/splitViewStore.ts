import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { ScopedThreadRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { createContext } from "react";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "./lib/storage";
import { randomUUID } from "./lib/utils";

// T3 Code Custom: up to 4 columns of 1 or 2 chats. Each pane keeps its own thread; the active
// pane is the one the URL shows, so route shortcuts, panels, and the sidebar highlight follow it.

export const MAX_SPLIT_COLUMNS = 4;
export const MAX_SPLIT_ROWS = 2;
const MIN_SPLIT_ROW_RATIO = 0.2;
const MAX_SPLIT_ROW_RATIO = 0.8;
export const MIN_SPLIT_COLUMN_WEIGHT = 0.35;

export interface SplitPane {
  readonly id: string;
  // The active pane's thread is the URL's; this keeps its last one for matching.
  readonly threadRef: ScopedThreadRef | null;
}

export interface SplitColumn {
  readonly id: string;
  readonly panes: readonly SplitPane[];
  readonly weight: number;
}

interface SplitViewState {
  readonly columns: readonly SplitColumn[];
  readonly activePaneId: string;
  // The top row's share of the height, for every column with two panes.
  readonly rowRatio: number;
}

export type SplitPlacement =
  | { readonly kind: "auto" }
  | { readonly kind: "replace"; readonly paneId: string }
  | { readonly kind: "beside"; readonly paneId: string; readonly side: "left" | "right" }
  | { readonly kind: "stack"; readonly paneId: string; readonly side: "top" | "bottom" };

const FIRST_PANE_ID = "pane-0";
const INITIAL_STATE: SplitViewState = {
  columns: [{ id: "column-0", panes: [{ id: FIRST_PANE_ID, threadRef: null }], weight: 1 }],
  activePaneId: FIRST_PANE_ID,
  rowRatio: 0.5,
};

const isThreadRef = Schema.is(ScopedThreadRef);
const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function sanitizeState(value: unknown): SplitViewState {
  const raw = value as Partial<SplitViewState> | null;
  const columns = (Array.isArray(raw?.columns) ? raw.columns : [])
    .slice(0, MAX_SPLIT_COLUMNS)
    .flatMap((column: Partial<SplitColumn>) => {
      const panes = (Array.isArray(column?.panes) ? column.panes : [])
        .slice(0, MAX_SPLIT_ROWS)
        .filter((pane: Partial<SplitPane>) => typeof pane?.id === "string")
        .map((pane: Partial<SplitPane>) => ({
          id: pane.id!,
          threadRef: isThreadRef(pane.threadRef) ? pane.threadRef : null,
        }));
      return typeof column?.id === "string" && panes.length > 0
        ? [{ id: column.id, panes, weight: clamp(Number(column.weight) || 1, 0.2, 5) }]
        : [];
    });
  if (columns.length === 0) return INITIAL_STATE;
  const paneIds = columns.flatMap((column) => column.panes.map((pane) => pane.id));
  const activePaneId =
    typeof raw?.activePaneId === "string" && paneIds.includes(raw.activePaneId)
      ? raw.activePaneId
      : paneIds[0]!;
  return {
    columns,
    activePaneId,
    rowRatio: clamp(Number(raw?.rowRatio) || 0.5, MIN_SPLIT_ROW_RATIO, MAX_SPLIT_ROW_RATIO),
  };
}

export const useSplitViewStore = create<SplitViewState>()(
  persist(() => INITIAL_STATE, {
    name: "t3code-custom:split-view:v2",
    storage: createJSONStorage(() =>
      resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
    ),
    version: 2,
    merge: (persisted) => sanitizeState(persisted),
  }),
);

function sameThread(left: ScopedThreadRef | null, right: ScopedThreadRef | null) {
  return left !== null && right !== null && scopedThreadKey(left) === scopedThreadKey(right);
}

export function splitPanes(state: SplitViewState): readonly SplitPane[] {
  return state.columns.flatMap((column) => column.panes);
}

export function isSplitViewOpen() {
  return splitPanes(useSplitViewStore.getState()).length > 1;
}

/** The pane the URL shows: whichever other pane already holds the URL's thread, if any. */
export function resolveActiveSplitPaneId(
  state: SplitViewState,
  urlThreadRef: ScopedThreadRef | null,
): string {
  const panes = splitPanes(state);
  const holder = panes.find(
    (pane) => pane.id !== state.activePaneId && sameThread(pane.threadRef, urlThreadRef),
  );
  if (holder) return holder.id;
  return panes.some((pane) => pane.id === state.activePaneId) ? state.activePaneId : panes[0]!.id;
}

function mapPanes(
  columns: readonly SplitColumn[],
  update: (pane: SplitPane) => SplitPane,
): readonly SplitColumn[] {
  return columns.map((column) => ({ ...column, panes: column.panes.map(update) }));
}

/** Records the URL's thread as the active pane's, after a navigation. */
export function syncSplitViewWithUrl(urlThreadRef: ScopedThreadRef | null) {
  const state = useSplitViewStore.getState();
  const activePaneId = resolveActiveSplitPaneId(state, urlThreadRef);
  const active = splitPanes(state).find((pane) => pane.id === activePaneId);
  const needsThread = urlThreadRef !== null && !sameThread(active?.threadRef ?? null, urlThreadRef);
  if (activePaneId === state.activePaneId && !needsThread) return;
  useSplitViewStore.setState({
    activePaneId,
    columns: needsThread
      ? mapPanes(state.columns, (pane) =>
          pane.id === activePaneId ? { ...pane, threadRef: urlThreadRef } : pane,
        )
      : state.columns,
  });
}

function newPane(threadRef: ScopedThreadRef): SplitPane {
  return { id: randomUUID(), threadRef };
}

type PanePlacement = Exclude<SplitPlacement, { readonly kind: "auto" }>;

function resolveAutoPlacement(state: SplitViewState): PanePlacement {
  const columns = state.columns;
  if (columns.length < MAX_SPLIT_COLUMNS) {
    return { kind: "beside", paneId: columns.at(-1)!.panes[0]!.id, side: "right" };
  }
  const single = columns.find((column) => column.panes.length < MAX_SPLIT_ROWS);
  if (single) return { kind: "stack", paneId: single.panes[0]!.id, side: "bottom" };
  const lastInactive = [...splitPanes(state)]
    .reverse()
    .find((pane) => pane.id !== state.activePaneId);
  return { kind: "replace", paneId: lastInactive!.id };
}

/**
 * Shows a thread in a pane. "navigate" means the target pane follows the URL, so the caller
 * moves the URL to the thread instead.
 */
export function placeThreadInSplitPane(
  threadRef: ScopedThreadRef,
  requested: SplitPlacement,
  urlThreadRef: ScopedThreadRef | null,
): "navigate" | "placed" | "noop" {
  const synced = useSplitViewStore.getState();
  const activePaneId = resolveActiveSplitPaneId(synced, urlThreadRef);
  const state: SplitViewState = {
    ...synced,
    activePaneId,
    columns: urlThreadRef
      ? mapPanes(synced.columns, (pane) =>
          pane.id === activePaneId ? { ...pane, threadRef: urlThreadRef } : pane,
        )
      : synced.columns,
  };
  if (splitPanes(state).some((pane) => sameThread(pane.threadRef, threadRef))) return "noop";
  let placement: PanePlacement =
    requested.kind === "auto" ? resolveAutoPlacement(state) : requested;
  const targetPaneId = placement.paneId;
  const columnIndex = state.columns.findIndex((column) =>
    column.panes.some((pane) => pane.id === targetPaneId),
  );
  if (columnIndex < 0) return "noop";
  const column = state.columns[columnIndex]!;
  if (placement.kind === "beside" && state.columns.length >= MAX_SPLIT_COLUMNS) {
    placement = { kind: "replace", paneId: placement.paneId };
  }
  if (placement.kind === "stack" && column.panes.length >= MAX_SPLIT_ROWS) {
    placement = { kind: "replace", paneId: placement.paneId };
  }
  let columns = state.columns;
  switch (placement.kind) {
    case "replace": {
      if (placement.paneId === activePaneId) {
        useSplitViewStore.setState(state);
        return "navigate";
      }
      const paneId = placement.paneId;
      columns = mapPanes(columns, (pane) => (pane.id === paneId ? { ...pane, threadRef } : pane));
      break;
    }
    case "beside": {
      const index = placement.side === "left" ? columnIndex : columnIndex + 1;
      columns = [
        ...columns.slice(0, index),
        { id: randomUUID(), panes: [newPane(threadRef)], weight: 1 },
        ...columns.slice(index),
      ];
      break;
    }
    case "stack": {
      const panes =
        placement.side === "top"
          ? [newPane(threadRef), ...column.panes]
          : [...column.panes, newPane(threadRef)];
      columns = columns.map((entry, index) =>
        index === columnIndex ? { ...entry, panes } : entry,
      );
      break;
    }
  }
  useSplitViewStore.setState({ ...state, columns });
  return "placed";
}

/** The pane to show once `paneId` closes: its column partner, else the nearest column's. */
export function splitPaneNeighbor(state: SplitViewState, paneId: string): SplitPane | null {
  const columnIndex = state.columns.findIndex((column) =>
    column.panes.some((pane) => pane.id === paneId),
  );
  if (columnIndex < 0) return null;
  const partner = state.columns[columnIndex]!.panes.find((pane) => pane.id !== paneId);
  if (partner) return partner;
  return (
    state.columns[columnIndex - 1]?.panes[0] ?? state.columns[columnIndex + 1]?.panes[0] ?? null
  );
}

export function removeSplitPane(paneId: string) {
  const state = useSplitViewStore.getState();
  if (splitPanes(state).length <= 1) return;
  const neighbor = splitPaneNeighbor(state, paneId);
  const columns = state.columns
    .map((column) => ({ ...column, panes: column.panes.filter((pane) => pane.id !== paneId) }))
    .filter((column) => column.panes.length > 0);
  useSplitViewStore.setState({
    columns,
    activePaneId:
      state.activePaneId === paneId
        ? (neighbor?.id ?? columns[0]!.panes[0]!.id)
        : state.activePaneId,
  });
}

export function setSplitColumnWeights(columnIndex: number, left: number, right: number) {
  const state = useSplitViewStore.getState();
  useSplitViewStore.setState({
    columns: state.columns.map((column, index) =>
      index === columnIndex
        ? { ...column, weight: left }
        : index === columnIndex + 1
          ? { ...column, weight: right }
          : column,
    ),
  });
}

export function resetSplitSizes() {
  const state = useSplitViewStore.getState();
  useSplitViewStore.setState({
    rowRatio: 0.5,
    columns: state.columns.map((column) => ({ ...column, weight: 1 })),
  });
}

export function setSplitRowRatio(ratio: number) {
  useSplitViewStore.setState({ rowRatio: clamp(ratio, MIN_SPLIT_ROW_RATIO, MAX_SPLIT_ROW_RATIO) });
}

/** Keys of the threads open in split panes, for the sidebar's split mark. */
export function useSplitPaneThreadKeys(urlThreadRef: ScopedThreadRef | null): ReadonlySet<string> {
  const state = useSplitViewStore();
  const panes = splitPanes(state);
  if (panes.length <= 1) return EMPTY_KEYS;
  const activePaneId = resolveActiveSplitPaneId(state, urlThreadRef);
  const keys = new Set<string>();
  for (const pane of panes) {
    const threadRef = pane.id === activePaneId ? urlThreadRef : pane.threadRef;
    if (threadRef) keys.add(scopedThreadKey(threadRef));
  }
  return keys;
}
const EMPTY_KEYS: ReadonlySet<string> = new Set();

export interface SplitPaneContextValue {
  readonly active: boolean;
  readonly folder: { readonly name: string; readonly color: string | undefined } | null;
  readonly onClose: () => void;
}

/** Set inside a split pane; null when one chat fills the window. */
export const SplitPaneContext = createContext<SplitPaneContextValue | null>(null);
