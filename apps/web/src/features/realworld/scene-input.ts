type Actions = {
  acceptsKeys: () => boolean;
  reset: () => void;
  camera: () => void;
  onVisibility: () => void;
  drag: (dx: number, dy: number, pan: boolean) => void;
  zoom: (delta: number) => boolean;
};

/** Owns route and camera shortcuts and canvas pointer capture. */
export class SceneInput {
  private readonly hooks = new AbortController();
  private drag?: { x: number; y: number; id: number; pan: boolean };
  get closed() {
    return this.hooks.signal.aborted;
  }
  constructor(canvas: HTMLCanvasElement, actions: Actions) {
    const signal = this.hooks.signal;
    window.addEventListener(
      "keydown",
      (e) => {
        if (
          !actions.acceptsKeys() ||
          (e.code !== "KeyR" && e.code !== "KeyC") ||
          e.metaKey ||
          e.ctrlKey ||
          e.altKey ||
          (e.target instanceof HTMLElement &&
            e.target.closest("input,select,textarea,button,[contenteditable]"))
        )
          return;
        e.preventDefault();
        if (e.code === "KeyR" && !e.repeat) actions.reset();
        if (e.code === "KeyC" && !e.repeat) actions.camera();
      },
      { signal },
    );
    window.addEventListener("blur", () => this.clear(), { signal });
    document.addEventListener(
      "visibilitychange",
      () => {
        this.clear();
        actions.onVisibility();
      },
      { signal },
    );
    canvas.addEventListener(
      "pointerdown",
      (e) => {
        canvas.focus({ preventScroll: true });
        canvas.setPointerCapture(e.pointerId);
        this.drag = {
          x: e.clientX,
          y: e.clientY,
          id: e.pointerId,
          pan: e.button === 2 || e.shiftKey,
        };
      },
      { signal },
    );
    canvas.addEventListener(
      "pointermove",
      (e) => {
        if (this.drag?.id !== e.pointerId) return;
        const dx = e.clientX - this.drag.x,
          dy = e.clientY - this.drag.y;
        this.drag.x = e.clientX;
        this.drag.y = e.clientY;
        actions.drag(dx, dy, this.drag.pan);
      },
      { signal },
    );
    const release = (e: PointerEvent) => {
      if (e.pointerId === this.drag?.id) this.drag = undefined;
    };
    canvas.addEventListener("pointerup", release, { signal });
    canvas.addEventListener("pointercancel", release, { signal });
    canvas.addEventListener("lostpointercapture", release, { signal });
    canvas.addEventListener("contextmenu", (e) => e.preventDefault(), {
      signal,
    });
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (actions.zoom(e.deltaY)) e.preventDefault();
      },
      { signal, passive: false },
    );
  }
  clear() {
    this.drag = undefined;
  }
  close() {
    this.hooks.abort();
    this.clear();
  }
}
