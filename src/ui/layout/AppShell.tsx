import { createEffect, createSignal, For, lazy, Loading, Show } from "solid-js";
import { editorStore, type GlobalTab } from "../../state/editorStore";
import { registerGlobalShortcuts } from "../../state/shortcuts";
import { EditorModals } from "../modals/EditorModals";
import { PhIcon, type PhIconName } from "../primitives/PhIcon";
import { CanvasViewport } from "./CanvasViewport";
import { DetailsPane } from "./DetailsPane";
import { LayerTree } from "./LayerTree";
import { Toolbar } from "./Toolbar";
import { ToolsSidebar } from "./ToolsSidebar";

const WiringView = lazy(() =>
  import("../modals/WiringView").then((m) => ({ default: m.WiringView })),
);
const PlateGenView = lazy(() =>
  import("../modals/PlateGenView").then((m) => ({ default: m.PlateGenView })),
);
const PcbGenView = lazy(() =>
  import("../modals/PcbGenView").then((m) => ({ default: m.PcbGenView })),
);
const PrintView = lazy(() =>
  import("../modals/PrintView").then((m) => ({ default: m.PrintView })),
);
const ImageExportView = lazy(() =>
  import("../modals/ImageExportView").then((m) => ({ default: m.ImageExportView })),
);
const AboutView = lazy(() =>
  import("../modals/AboutView").then((m) => ({ default: m.AboutView })),
);

function Ai03Logo() {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width="24"
      height="24"
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      class="h-6 w-6 shrink-0 text-text"
    >
      <path d="M12 0C5.37 0 0 5.37 0 12C0 18.63 5.37 24 12 24C18.63 24 24 18.63 24 12C24 5.37 18.63 0 12 0ZM11.19 2.18C13.93 1.95 16.65 2.88 18.68 4.75C20.7 6.62 21.86 9.24 21.86 12C21.86 17.44 17.44 21.86 12 21.86C6.56 21.86 2.14 17.44 2.14 12C2.14 6.87 6.08 2.6 11.19 2.18Z" />
      <g transform="translate(6.4, 6.4)">
        <path d="M4.8 1.6L6.4 1.6L6.4 0L4.8 0L4.8 1.6ZM4.8 4.8L4.8 3.2L3.2 3.2L3.2 4.8L4.8 4.8ZM1.6 8L3.2 8L3.2 6.4L1.6 6.4L1.6 8ZM0 11.2L1.6 11.2L1.6 9.6L0 9.6L0 11.2ZM4.8 8L6.4 8L6.4 6.4L4.8 6.4L4.8 8ZM6.4 4.8L8 4.8L8 3.2L6.4 3.2L6.4 4.8ZM8 8L9.6 8L9.6 6.4L8 6.4L8 8ZM9.6 11.2L11.2 11.2L11.2 9.6L9.6 9.6L9.6 11.2Z" />
      </g>
    </svg>
  );
}

interface WorkspaceToolOption {
  id: GlobalTab;
  label: string;
  description: string;
  icon: PhIconName;
  dividerBefore?: boolean;
}

const WORKSPACE_TOOLS: readonly WorkspaceToolOption[] = [
  {
    id: "editor",
    label: "Key Layout Editor",
    description: "Place keys and specify legends",
    icon: "wrench",
  },
  {
    id: "plate-gen",
    label: "Plate Generator",
    description: "Generate switch plate data",
    icon: "blueprint",
  },
  {
    id: "wiring",
    label: "Matrix Wiring",
    description: "Assign electrical rows & columns per key",
    icon: "circuitry",
  },
  {
    id: "pcb-gen",
    label: "PCB Generator",
    description: "Generate KiCad PCB starter project",
    icon: "cpu",
  },
  {
    id: "print",
    label: "Print",
    description: "Print 1:1 scale PDFs onto paper for real-world testing",
    icon: "printer",
  },
  {
    id: "image-export",
    label: "Image Export",
    description: "Export raster or vector SVG images of the layout",
    icon: "image",
  },
  {
    id: "about",
    label: "About",
    description: "Overview, shortcuts, and third-party licenses",
    icon: "info",
    dividerBefore: true,
  },
];

export function AppShell() {
  const [switcherOpen, setSwitcherOpen] = createSignal(false);
  let switcherRef: HTMLDivElement | undefined;

  createEffect(
    () => undefined,
    () => registerGlobalShortcuts(),
  );

  // Apply persisted UI theme to <html data-theme="..."> (defaults to light)
  createEffect(
    () => editorStore.preferences().uiTheme,
    (theme) => {
      document.documentElement.dataset.theme = theme;
    },
  );

  // Close workspace switcher dropdown on outside click or Escape
  createEffect(
    () => switcherOpen(),
    (isOpen) => {
      if (!isOpen) return;
      const onPointerDown = (e: PointerEvent) => {
        if (switcherRef && !switcherRef.contains(e.target as Node)) {
          setSwitcherOpen(false);
        }
      };
      const onKeyDown = (e: KeyboardEvent) => {
        if (e.key === "Escape") setSwitcherOpen(false);
      };
      window.addEventListener("pointerdown", onPointerDown);
      window.addEventListener("keydown", onKeyDown);
      return () => {
        window.removeEventListener("pointerdown", onPointerDown);
        window.removeEventListener("keydown", onKeyDown);
      };
    },
  );

  const activeToolMeta = () => {
    const tab = editorStore.activeGlobalTab();
    const found = WORKSPACE_TOOLS.find((t) => t.id === tab);
    return found ?? WORKSPACE_TOOLS[0]!;
  };

  const isDark = () => editorStore.preferences().uiTheme === "dark";
  const toggleTheme = () => {
    editorStore.updatePreferences({ uiTheme: isDark() ? "light" : "dark" });
  };

  const toggleAbout = () => {
    if (editorStore.activeGlobalTab() === "about") {
      editorStore.setActiveGlobalTab("editor");
    } else {
      editorStore.setActiveGlobalTab("about");
    }
  };

  return (
    <div class="flex h-screen w-screen flex-col overflow-hidden bg-panel text-text">
      {/* Top Navbar (48px) */}
      <header class="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center border-b border-border bg-navbar px-3">
        {/* Left: ai03 Brand Mark + Title + Attribution */}
        <div class="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={() => editorStore.setActiveGlobalTab("editor")}
            class="flex shrink-0 items-center gap-2.5 text-left focus:outline-none"
            title="Return to Key Layout Editor"
          >
            <Ai03Logo />
            <span class="text-[18px] font-medium leading-none tracking-[-0.01em] text-text">
              Keyboard Planner
            </span>
          </button>
          <div class="hidden flex-col leading-[1.2] sm:flex">
            <span class="text-[11px] font-medium text-text">V0.2 by ai03</span>
            <span class="text-[11px] font-medium text-text-muted">kbplan.ai03.com</span>
          </div>
        </div>

        {/* Center: Future-proof Workspace Tool Switcher Pill */}
        <div ref={switcherRef} class="relative flex justify-center">
          <button
            type="button"
            onClick={() => setSwitcherOpen((o) => !o)}
            aria-expanded={switcherOpen() ? "true" : "false"}
            aria-haspopup="listbox"
            class={`flex h-[30px] w-56 items-center justify-between rounded-full border px-3 text-[13px] font-medium transition-colors select-none focus:outline-none focus-visible:ring-1 focus-visible:ring-selection sm:w-[280px] ${
              switcherOpen()
                ? "border-control-active bg-control-active text-control-active-fg"
                : "border-transparent bg-pill text-text-secondary hover:border-border hover:bg-pill-hover hover:text-text"
            }`}
          >
            <PhIcon name={activeToolMeta().icon} size={16} />
            <span class="truncate px-2">{activeToolMeta().label}</span>
            <PhIcon
              name="caret-down"
              size={14}
              class={`transition-transform ${switcherOpen() ? "rotate-180" : ""}`}
            />
          </button>

          <Show when={switcherOpen()}>
            <div
              role="listbox"
              class="absolute left-1/2 top-full z-50 mt-1.5 w-[280px] -translate-x-1/2 rounded-[6px] border border-border-strong bg-panel-elevated py-1 shadow-2xl"
            >
              <div class="px-2.5 py-1 text-[10px] font-medium uppercase tracking-wider text-text-muted">
                Workspaces
              </div>
              <For each={WORKSPACE_TOOLS}>
                {(tool) => {
                  const isActive = () => editorStore.activeGlobalTab() === tool.id;
                  return (
                    <>
                      <Show when={tool.dividerBefore}>
                        <div class="my-1 border-t border-border" aria-hidden="true" />
                      </Show>
                      <button
                        type="button"
                        role="option"
                        aria-selected={isActive() ? "true" : "false"}
                        onClick={() => {
                          editorStore.setActiveGlobalTab(tool.id);
                          setSwitcherOpen(false);
                        }}
                        class={`flex w-full items-center gap-2.5 px-2.5 py-2 text-left transition-colors ${
                          isActive()
                            ? "bg-panel-hover text-text"
                            : "text-text hover:bg-panel-hover/70"
                        }`}
                      >
                        <PhIcon
                          name={tool.icon}
                          size={16}
                          class={isActive() ? "text-text" : "text-text-muted"}
                        />
                        <span class="flex min-w-0 flex-1 flex-col">
                          <span class="text-xs font-medium leading-tight">{tool.label}</span>
                          <span class="truncate text-[10px] text-text-muted">
                            {tool.description}
                          </span>
                        </span>
                        <Show when={isActive()}>
                          <PhIcon name="check" size={14} class="text-text" />
                        </Show>
                      </button>
                    </>
                  );
                }}
              </For>
            </div>
          </Show>
        </div>

        {/* Right: About Icon + Light/Dark Theme Toggle */}
        <div class="flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={toggleAbout}
            title="About & Third-Party Licenses"
            aria-label="About & Third-Party Licenses"
            aria-pressed={editorStore.activeGlobalTab() === "about" ? "true" : "false"}
            class={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors focus:outline-none focus-visible:ring-1 focus-visible:ring-selection ${
              editorStore.activeGlobalTab() === "about"
                ? "bg-control-active text-control-active-fg"
                : "text-text-muted hover:bg-panel-hover hover:text-text"
            }`}
          >
            <PhIcon name="info" size={20} />
          </button>
          <button
            type="button"
            onClick={toggleTheme}
            title={isDark() ? "Switch to Light Mode" : "Switch to Dark Mode"}
            aria-label={isDark() ? "Switch to Light Mode" : "Switch to Dark Mode"}
            class="inline-flex h-8 w-8 items-center justify-center rounded-full text-text-muted transition-colors hover:bg-panel-hover hover:text-text focus:outline-none focus-visible:ring-1 focus-visible:ring-selection"
          >
            <PhIcon name={isDark() ? "moon" : "sun"} size={20} />
          </button>
        </div>
      </header>

      {/* Key Layout Editor Workspace */}
      <Show when={editorStore.activeGlobalTab() === "editor"}>
        <Toolbar />
        <div class="flex min-h-0 flex-1">
          <ToolsSidebar />
          <CanvasViewport />
          <Show when={editorStore.preferences().layersSidebarOpen}>
            <LayerTree />
          </Show>
        </div>
        <DetailsPane />
      </Show>

      {/* Matrix Wiring Workspace */}
      <Show when={editorStore.activeGlobalTab() === "wiring"}>
        <Loading
          fallback={
            <div class="flex flex-1 items-center justify-center text-xs text-text-muted">
              Loading Matrix Wiring…
            </div>
          }
        >
          <WiringView />
        </Loading>
      </Show>

      {/* Plate Generator Workspace */}
      <Show when={editorStore.activeGlobalTab() === "plate-gen"}>
        <Loading
          fallback={
            <div class="flex flex-1 items-center justify-center text-xs text-text-muted">
              Loading Plate Generator…
            </div>
          }
        >
          <PlateGenView />
        </Loading>
      </Show>

      {/* KiCad 10 PCB Generator Workspace */}
      <Show when={editorStore.activeGlobalTab() === "pcb-gen"}>
        <Loading
          fallback={
            <div class="flex flex-1 items-center justify-center text-xs text-text-muted">
              Loading PCB Generator…
            </div>
          }
        >
          <PcbGenView />
        </Loading>
      </Show>

      {/* 1:1 Print Workspace */}
      <Show when={editorStore.activeGlobalTab() === "print"}>
        <Loading
          fallback={
            <div class="flex flex-1 items-center justify-center text-xs text-text-muted">
              Loading Print…
            </div>
          }
        >
          <PrintView />
        </Loading>
      </Show>

      {/* Image Export Workspace */}
      <Show when={editorStore.activeGlobalTab() === "image-export"}>
        <Loading
          fallback={
            <div class="flex flex-1 items-center justify-center text-xs text-text-muted">
              Loading Image Export…
            </div>
          }
        >
          <ImageExportView />
        </Loading>
      </Show>

      {/* About & Licenses View */}
      <Show when={editorStore.activeGlobalTab() === "about"}>
        <Loading
          fallback={
            <div class="flex flex-1 items-center justify-center text-xs text-text-muted">
              Loading About…
            </div>
          }
        >
          <AboutView />
        </Loading>
      </Show>

      <EditorModals />

      {/* Transient Status Toast */}
      <Show when={editorStore.toast()}>
        {(msg) => (
          <div class="pointer-events-none fixed bottom-64 left-1/2 z-50 -translate-x-1/2 rounded-[6px] border border-border-strong bg-control-active px-3 py-1.5 text-xs font-medium text-control-active-fg shadow-xl">
            {msg()}
          </div>
        )}
      </Show>
    </div>
  );
}
