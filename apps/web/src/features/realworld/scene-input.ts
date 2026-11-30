const controls = new Set([
  "KeyW",
  "KeyA",
  "KeyS",
  "KeyD",
  "ArrowUp",
  "ArrowLeft",
  "ArrowDown",
  "ArrowRight",
  "Space",
  "ShiftLeft",
  "ShiftRight",
  "KeyQ",
  "KeyE",
  "Tab",
  "KeyR",
  "KeyC",
  "KeyZ",
  "KeyX",
]);

type Actions = {
  acceptsKeys: () => boolean;
  reset: () => void;
  camera: () => void;
  onVisibility: () => void;
  drag: (dx: number, dy: number, pan: boolean) => void;
  zoom: (delta: number) => boolean;
  flightKeys?: () => boolean;
};

/** Owns browser event subscriptions, pointer capture, and held movement keys. */
export class SceneInput {
  private readonly hooks = new AbortController();
  private readonly keys = new Set<string>();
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
          !controls.has(e.code) ||
          e.metaKey ||
          e.ctrlKey ||
          e.altKey ||
          (e.target instanceof HTMLElement &&
            e.target.closest("input,select,textarea,button,[contenteditable]")) ||
          (e.code === "Tab" && !actions.flightKeys?.())
        )
          return;
        e.preventDefault();
        if (e.code === "KeyR" && !e.repeat) actions.reset();
        if (e.code === "KeyC" && !e.repeat) actions.camera();
        this.keys.add(e.code);
      },
      { signal },
    );
    window.addEventListener("keyup", (e) => this.keys.delete(e.code), {
      signal,
    });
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
  has(code: string) {
    return this.keys.has(code);
  }
  touch(code: string, enabled: boolean) {
    if (enabled) this.keys.add(code);
    else this.keys.delete(code);
  }
  clear() {
    this.keys.clear();
    this.drag = undefined;
  }
  close() {
    this.hooks.abort();
    this.clear();
  }
}
