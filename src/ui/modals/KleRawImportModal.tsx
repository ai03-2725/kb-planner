import { createEffect, createSignal, Show } from "solid-js";
import { editorStore } from "../../state/editorStore";
import { Button } from "../primitives/Button";
import { Modal } from "../primitives/Modal";
import { PhIcon } from "../primitives/PhIcon";

export interface KleRawImportModalProps {
  open: boolean;
  onClose: () => void;
}

const RAW_DATA_PLACEHOLDER = `["Esc","1","2","3"],
[{w:1.5},"Tab","Q","W"],
...`;

export function KleRawImportModal(props: KleRawImportModalProps) {
  const [rawText, setRawText] = createSignal("");
  const [parseError, setParseError] = createSignal<string | null>(null);
  let textareaRef: HTMLTextAreaElement | undefined;

  createEffect(
    () => props.open,
    (isOpen) => {
      if (isOpen) {
        setRawText("");
        setParseError(null);
        queueMicrotask(() => {
          textareaRef?.focus();
        });
      }
    },
  );

  const handleImport = () => {
    const res = editorStore.importKleRawText(rawText());
    if (!res.ok) {
      setParseError(res.error);
      return;
    }
    setParseError(null);
  };

  return (
    <Modal
      open={props.open}
      title="Import KLE Raw Data"
      onClose={props.onClose}
      widthClass="w-full max-w-2xl"
      footer={
        <>
          <Button size="md" onClick={() => props.onClose()}>
            Cancel
          </Button>
          <Button
            size="md"
            variant="primary"
            disabled={rawText().trim().length === 0}
            onClick={handleImport}
          >
            <PhIcon name="upload-simple" size={14} />
            <span>Import</span>
          </Button>
        </>
      }
    >
      <div class="flex flex-col gap-3">
        <div class="flex items-start gap-2 rounded-[4px] border border-border bg-panel px-3 py-2 text-[11px] leading-relaxed text-text-secondary">
          <span class="mt-0.5 shrink-0 text-text-muted">
            <PhIcon name="info" size={15} />
          </span>
          <p>
            Paste the text from Keyboard Layout Editor&apos;s{" "}
            <strong class="font-semibold text-text">&ldquo;Raw data&rdquo;</strong> tab below.<br/>
            This is not for downloaded{" "}
            <code class="font-mono text-text">.json</code> files — use the regular{" "}
            <strong class="font-semibold text-text">Import KLE JSON</strong> function for those instead.
          </p>
        </div>

        <textarea
          ref={textareaRef}
          aria-label="KLE raw data"
          placeholder={RAW_DATA_PLACEHOLDER}
          spellcheck={false}
          autocomplete="off"
          autocorrect="off"
          autocapitalize="off"
          value={rawText()}
          onInput={(e) => {
            setRawText(e.currentTarget.value);
            if (parseError() !== null) {
              setParseError(null);
            }
          }}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              handleImport();
            }
          }}
          class="h-64 min-h-[180px] max-h-[50vh] w-full resize-y rounded-[4px] border border-border bg-input p-2.5 font-mono text-xs leading-relaxed text-text placeholder:text-text-muted transition-colors hover:border-border-strong focus:border-selection focus:outline-none"
        />

        <Show when={parseError()}>
          {(err) => (
            <div
              role="alert"
              class="flex items-start gap-2 rounded-[4px] border border-danger-border bg-danger-bg px-3 py-2 text-xs text-danger-fg"
            >
              <span class="mt-0.5 shrink-0">
                <PhIcon name="warning" size={15} />
              </span>
              <span class="break-words leading-relaxed">{err()}</span>
            </div>
          )}
        </Show>
      </div>
    </Modal>
  );
}
