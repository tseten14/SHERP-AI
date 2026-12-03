import { useCallback, useState, type RefObject } from "react";
import { ClipboardPaste, ImageIcon, Upload } from "lucide-react";

type ScreenshotDockProps = {
  onImage: (file: File) => void;
  isProcessing: boolean;
  previewUrl: string | null;
  fileInputRef: RefObject<HTMLInputElement | null>;
};

/** Small on-map target for drag-drop and click-to-upload; global paste is handled in Index. */
export default function ScreenshotDock({
  onImage,
  isProcessing,
  previewUrl,
  fileInputRef,
}: ScreenshotDockProps) {
  const [dragOver, setDragOver] = useState(false);

  const pickFile = useCallback(
    (file: File | undefined) => {
      if (!file || !file.type.startsWith("image/") || isProcessing) return;
      onImage(file);
    },
    [onImage, isProcessing],
  );

  return (
    <div
      className="pointer-events-none absolute bottom-3 left-14 z-[500] flex max-w-[11rem] flex-col gap-1"
      aria-label="Screenshot input"
    >
      <label
        className={`pointer-events-auto flex cursor-pointer flex-col gap-1.5 rounded-[var(--radius)] border border-dashed px-2.5 py-2 text-left shadow-md backdrop-blur-sm transition-colors ${
          dragOver
            ? "border-primary bg-primary/15"
            : "border-border/80 bg-card/90 hover:border-primary/50"
        } ${isProcessing ? "pointer-events-none opacity-60" : ""}`}
        onDragEnter={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragOver={(e) => {
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragOver(false);
          pickFile(e.dataTransfer.files[0]);
        }}
      >
        <input
          type="file"
          accept="image/jpeg,image/png,image/webp,image/*"
          className="hidden"
          disabled={isProcessing}
          onChange={(e) => {
            pickFile(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
        <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
          <Upload className="h-3 w-3 shrink-0 text-primary" />
          Screenshot
        </span>
        {previewUrl ? (
          <img
            src={previewUrl}
            alt="Last uploaded screenshot"
            className="h-14 w-full rounded border border-border/70 object-contain bg-background/50"
          />
        ) : (
          <span className="flex h-14 w-full items-center justify-center rounded border border-border/50 bg-background/30">
            <ImageIcon className="h-5 w-5 text-muted-foreground/70" aria-hidden />
          </span>
        )}
        <span className="flex items-start gap-1 font-mono text-[10px] leading-snug text-muted-foreground">
          <ClipboardPaste className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
          Drop here or ⌘V / Ctrl+V
        </span>
      </label>
      <button
        type="button"
        className="pointer-events-auto self-start rounded-[var(--radius)] border border-border/70 bg-card/80 px-2 py-0.5 font-mono text-[10px] text-muted-foreground backdrop-blur-sm hover:text-foreground"
        disabled={isProcessing}
        onClick={() => fileInputRef.current?.click()}
      >
        Browse file…
      </button>
    </div>
  );
}