// Only the read-only city archive can reuse a serialized window. Never admit
// live data, user overlays, or the much larger detailed download packs.
export class SceneCache {
  private entries = new Map<string, Uint8Array<ArrayBuffer>>();
  private bytes = 0;

  constructor(private readonly budget = 20 * 1024 * 1024) {}

  get(key: string) {
    const body = this.entries.get(key);
    if (body) {
      this.entries.delete(key);
      this.entries.set(key, body);
    }
    return body;
  }

  encode(key: string, scene: object) {
    const body = new TextEncoder().encode(JSON.stringify(scene));
    if (body.byteLength > this.budget) return body;
    const previous = this.entries.get(key);
    if (previous) {
      this.bytes -= previous.byteLength;
      this.entries.delete(key);
    }
    while (
      this.entries.size >= 4 ||
      this.bytes + body.byteLength > this.budget
    ) {
      const [oldest, value] = this.entries.entries().next().value!;
      this.bytes -= value.byteLength;
      this.entries.delete(oldest);
    }
    this.entries.set(key, body);
    this.bytes += body.byteLength;
    return body;
  }
}
