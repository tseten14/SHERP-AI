/** Optional synthesized drivetrain and rolling noise. All frequencies are scenario
 * parameters. Audio starts only when a user explicitly enables the control. */
export class VehicleAudio {
  private context = new AudioContext();
  private master = this.context.createGain();
  private engine = this.context.createOscillator();
  private chassis = this.context.createBiquadFilter();
  private motor = this.context.createGain();
  private tire = this.context.createGain();
  private band = this.context.createBiquadFilter();
  private noise = this.context.createBufferSource();
  constructor() {
    const ctx = this.context;
    this.engine.setPeriodicWave(
      ctx.createPeriodicWave(
        new Float32Array(7),
        new Float32Array([0, 1, 0.29, 0.24, 0.1, 0.09, 0.04]),
      ),
    );
    this.chassis.type = "lowpass";
    this.chassis.frequency.value = 420;
    this.chassis.Q.value = 0.65;
    this.engine.connect(this.chassis).connect(this.motor).connect(this.master);
    const buffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const wave = buffer.getChannelData(0);
    let state = 572913;
    for (let i = 0; i < wave.length; i++) {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      wave[i] = state / 2147483648 - 1;
    }
    this.noise.buffer = buffer;
    this.noise.loop = true;
    this.band.type = "bandpass";
    this.band.Q.value = 0.6;
    this.noise.connect(this.band).connect(this.tire).connect(this.master);
    this.motor.gain.value = 0;
    this.tire.gain.value = 0;
    this.master.gain.value = 0.12;
    this.master.connect(ctx.destination);
    this.engine.start();
    this.noise.start();
  }
  async start() {
    await this.context.resume();
  }
  setActive(active: boolean) {
    if (!active && this.context.state === "running")
      void this.context.suspend().catch(() => {});
    else if (active && this.context.state === "suspended")
      void this.context.resume().catch(() => {});
  }
  update(id: string, kmh: number, gear: string, rain: boolean) {
    if (this.context.state !== "running") return;
    const heavy = ["bus", "semi", "box-truck", "truck", "service"].includes(id);
    const electric = id === "electric",
      v = Math.min(160, Math.abs(kmh));
    const ratio = Math.max(1, parseInt(gear.match(/\d+/)?.[0] ?? "1", 10));
    const rpm = Math.min(
      heavy ? 2450 : 5400,
      (heavy ? 580 : 720) + (v * (heavy ? 78 : 122)) / Math.pow(ratio, 0.83),
    );
    const t = this.context.currentTime;
    this.engine.frequency.setTargetAtTime(
      electric ? 45 + v * 1.4 : (rpm / 60) * (heavy ? 3 : 2),
      t,
      0.12,
    );
    this.motor.gain.setTargetAtTime(
      electric ? Math.min(0.1, v / 400) : 0.27 + Math.min(0.18, v / 280),
      t,
      0.12,
    );
    this.band.frequency.setTargetAtTime((rain ? 740 : 440) + v * 3.5, t, 0.2);
    this.tire.gain.setTargetAtTime(
      Math.min(0.55, v / (rain ? 115 : 170)),
      t,
      0.2,
    );
  }
  close() {
    this.engine.stop();
    this.noise.stop();
    this.master.disconnect();
    void this.context.close().catch(() => {});
  }
}
