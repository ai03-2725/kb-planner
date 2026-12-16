import { createEffect, Show } from "solid-js";
import { editorStore, type GlobalTab } from "../../state/editorStore";
import { registerGlobalShortcuts } from "../../state/shortcuts";
import { AboutView } from "../modals/AboutView";
import { EditorModals } from "../modals/EditorModals";
import { PrintExportView } from "../modals/PrintExportView";
import { CanvasViewport } from "./CanvasViewport";
import { DetailsPane } from "./DetailsPane";
import { LayerTree } from "./LayerTree";
import { Toolbar } from "./Toolbar";

export function AppShell() {
  createEffect(
    () => undefined,
    () => registerGlobalShortcuts(),
  );

  const globalTabs: { id: GlobalTab; label: string }[] = [
    { id: "editor", label: "Key Layout Editor" },
    { id: "export", label: "Print / Image Export" },
    { id: "about", label: "About" },
  ];

  return (
    <div class="flex h-screen w-screen flex-col overflow-hidden bg-canvas text-text">
      {/* Very Top Global Tabs Bar */}
      <header class="flex h-10 shrink-0 items-center justify-between border-b border-border bg-panel px-3">
        <div class="flex items-center gap-3">
          <div class="flex items-center gap-2">
            <span class="inline-block h-2.5 w-2.5 rounded-sm bg-selection" />
            <span class="text-xs font-bold tracking-wide text-text">KB Planner</span>
          </div>

          <input
            type="text"
            aria-label="Keyboard name"
            value={editorStore.doc().name}
            onInput={(e) => {
              const name = e.currentTarget.value;
              editorStore.mutateDocument(
                (draft) => {
                  draft.name = name;
                },
                "Rename keyboard",
                "rename-doc",
              );
            }}
            class="h-6 w-44 rounded border border-transparent bg-transparent px-1.5 text-xs text-text-muted transition-colors hover:border-border focus:border-selection focus:bg-canvas focus:text-text focus:outline-none"
          />
        </div>

        <nav class="flex h-full items-center gap-1">
          {globalTabs.map((tab) => (
            <button
              type="button"
              onClick={() => editorStore.setActiveGlobalTab(tab.id)}
              class={`flex h-full items-center border-b-2 px-3 text-xs font-medium transition-colors ${
                editorStore.activeGlobalTab() === tab.id
                  ? "border-selection text-text"
                  : "border-transparent text-text-muted hover:text-text"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <div class="w-44 text-right text-[11px] text-text-muted">
          {editorStore.scene().keyList.length} key
          {editorStore.scene().keyList.length === 1 ? "" : "s"}
        </div>
      </header>

      {/* Key Layout Editor Tab */}
      <Show when={editorStore.activeGlobalTab() === "editor"}>
        <Toolbar />
        <div class="flex min-h-0 flex-1">
          <LayerTree />
          <CanvasViewport />
        </div>
        <DetailsPane />
      </Show>

      {/* Print / Image Export Tab */}
      <Show when={editorStore.activeGlobalTab() === "export"}>
        <PrintExportView />
      </Show>

      {/* About & Licenses Tab */}
      <Show when={editorStore.activeGlobalTab() === "about"}>
        <AboutView />
      </Show>

      <EditorModals />

      {/* Transient Status Toast */}
      <Show when={editorStore.toast()}>
        {(msg) => (
          <div class="pointer-events-none fixed bottom-64 left-1/2 z-50 -translate-x-1/2 rounded-md border border-border-strong bg-panel-elevated px-3 py-1.5 text-xs text-text shadow-xl">
            {msg()}
          </div>
        )}
      </Show>
    </div>
  );
}
