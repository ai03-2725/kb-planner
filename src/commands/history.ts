import type { KeyboardDocument } from "../model/schema";

export interface HistoryEntry {
  doc: KeyboardDocument;
  label: string;
  coalesceKey?: string;
  timestamp: number;
}

export interface HistoryState {
  past: HistoryEntry[];
  present: KeyboardDocument;
  future: HistoryEntry[];
}

const MAX_HISTORY = 200;
const COALESCE_WINDOW_MS = 450;

export function createHistoryState(initialDoc: KeyboardDocument): HistoryState {
  return {
    past: [],
    present: initialDoc,
    future: [],
  };
}

export function pushHistory(
  state: HistoryState,
  nextDoc: KeyboardDocument,
  label: string,
  coalesceKey?: string,
  now = Date.now(),
): HistoryState {
  if (nextDoc === state.present) return state;

  const lastPast = state.past[state.past.length - 1];
  const shouldCoalesce =
    coalesceKey !== undefined &&
    lastPast !== undefined &&
    lastPast.coalesceKey === coalesceKey &&
    now - lastPast.timestamp <= COALESCE_WINDOW_MS;

  if (shouldCoalesce) {
    // Keep the original pre-burst snapshot in past, just refresh timestamp & present
    const updatedPast = state.past.slice(0, -1);
    updatedPast.push({ ...lastPast, timestamp: now });
    return {
      past: updatedPast,
      present: nextDoc,
      future: [],
    };
  }

  const nextPast = [
    ...state.past,
    {
      doc: state.present,
      label,
      coalesceKey,
      timestamp: now,
    },
  ];
  if (nextPast.length > MAX_HISTORY) {
    nextPast.splice(0, nextPast.length - MAX_HISTORY);
  }

  return {
    past: nextPast,
    present: nextDoc,
    future: [],
  };
}

export function undoHistory(state: HistoryState): HistoryState {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1]!;
  return {
    past: state.past.slice(0, -1),
    present: previous.doc,
    future: [
      {
        doc: state.present,
        label: previous.label,
        timestamp: Date.now(),
      },
      ...state.future,
    ],
  };
}

export function redoHistory(state: HistoryState): HistoryState {
  if (state.future.length === 0) return state;
  const next = state.future[0]!;
  return {
    past: [
      ...state.past,
      {
        doc: state.present,
        label: next.label,
        timestamp: Date.now(),
      },
    ],
    present: next.doc,
    future: state.future.slice(1),
  };
}
