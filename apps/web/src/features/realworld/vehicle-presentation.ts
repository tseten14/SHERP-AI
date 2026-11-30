import { Mesh, MeshStandardMaterial, Object3D, SpotLight } from "three";
import { sedan, type PlayerProfile } from "./player-vehicle";
import { clamp } from "./geo";

/** Visual load transfer and vehicle lighting. Wheel-ground contacts stay in the physics rig. */
export class VehiclePresentation {
  private readonly chassis;
  private readonly lamps = new Map<string, MeshStandardMaterial>();
  private readonly beam = new SpotLight(0xffedcc, 0, 46, 0.5, 0.68, 1.8);
  night = 0;
  constructor(root: Object3D, scene: Object3D) {
    this.chassis = root.getObjectByName("chassis");
    root.traverse((part) => {
      if (
        part instanceof Mesh &&
        part.material instanceof MeshStandardMaterial &&
        part.material.name
      )
        this.lamps.set(part.material.name, part.material);
    });
    this.beam.visible = false;
    scene.add(this.beam, this.beam.target);
  }

  update(
    driving: boolean,
    x: number,
    y: number,
    z: number,
    yaw: number,
    grade: number,
    dt: number,
    speed: number,
    acceleration: number,
    steer: number,
    braking: boolean,
    signal: number,
    seconds: number,
    profile: PlayerProfile = sedan,
  ) {
    this.beam.visible = driving && this.night > 0.03;
    if (this.beam.visible) {
      const sx = Math.sin(yaw),
        cz = Math.cos(yaw);
      this.beam.position.set(
        x + sx * profile.bodyLength * 0.47,
        y + Math.min(1.28, profile.height * 0.49),
        z - cz * profile.bodyLength * 0.47,
      );
      this.beam.target.position.set(
        x + sx * 28,
        y + 0.18 + Math.tan(grade) * 28,
        z - cz * 28,
      );
      this.beam.intensity = 110 * this.night;
    }
    if (!driving) return;
    const gain = -Math.expm1(-9 * Math.max(0, dt));
    if (this.chassis) {
      const pitch = clamp(acceleration * 0.009, -0.05, 0.05);
      const roll = clamp(
        ((speed * speed * Math.tan(steer)) / profile.wheelbase) * 0.012,
        -0.07,
        0.07,
      );
      this.chassis.rotation.x += (pitch - this.chassis.rotation.x) * gain;
      this.chassis.rotation.y += (roll - this.chassis.rotation.y) * gain;
    }
    const pulse = Math.floor(seconds * 2.8) % 2 === 0;
    const brake = this.lamps.get("tail_light"),
      left = this.lamps.get("indicator_left"),
      right = this.lamps.get("indicator_right");
    if (brake)
      brake.emissiveIntensity =
        braking || acceleration < -1.2 ? 3.4 : 0.34 + this.night * 0.55;
    if (left) left.emissiveIntensity = pulse && signal < 0 ? 3 : 0.04;
    if (right) right.emissiveIntensity = pulse && signal > 0 ? 3 : 0.04;
  }
  dispose() {
    this.beam.target.removeFromParent();
    this.beam.removeFromParent();
    this.beam.dispose();
  }
}
