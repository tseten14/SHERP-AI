import * as THREE from "three";
import type { actors, Layers } from "./actors";
export function perception() {
  const group = new THREE.Group();
  const coverage = new THREE.Mesh(
    new THREE.RingGeometry(31.8, 32, 80),
    new THREE.MeshBasicMaterial({ color: 0x00877a, side: THREE.DoubleSide }),
  );
  coverage.position.z = 0.18;
  group.add(coverage);
  const shapes = {
    vehicle: new THREE.BoxGeometry(1, 1, 1),
    pedestrian: new THREE.SphereGeometry(0.5, 12, 10),
    cone: new THREE.ConeGeometry(0.5, 1, 12).rotateX(Math.PI / 2),
  };
  const edges=new THREE.EdgesGeometry(shapes.vehicle);
  const outline=new THREE.LineBasicMaterial({color:0x57e8cc});
  const slots = Array.from({ length: 9 }, () => {
    const group = new THREE.Group();
    const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>(
      shapes.vehicle,
      new THREE.MeshBasicMaterial({ color: 0x167586 }),
    );
    const cloud = new Float32Array(96 * 3);
    for (let i = 0; i < 96; i++) {
      const theta = (i * Math.PI) / 12;
      cloud[i * 3] = 0.54 * Math.cos(theta);
      cloud[i * 3 + 1] = 0.54 * Math.sin(theta);
      cloud[i * 3 + 2] = (Math.floor(i / 24) / 3 - 0.5) * 1.1;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(cloud, 3));
    const points = new THREE.Points(
      geometry,
      new THREE.PointsMaterial({
        color: 0xf5e752,
        size: 2,
        sizeAttenuation: false,
      }),
    );
    const box=new THREE.LineSegments(edges,outline);
    box.scale.setScalar(1.1);group.add(mesh,points,box);
    const canvas=document.createElement("canvas");canvas.width=256;canvas.height=48;
    const texture=new THREE.CanvasTexture(canvas),label=new THREE.Sprite(new THREE.SpriteMaterial({map:texture,depthTest:false}));
    label.scale.set(5.3,1,1);
    return {group,mesh,points,box,label,texture,ctx:canvas.getContext("2d"),text:"",last:0};
  });
  slots.forEach((s) => group.add(s.group,s.label));
  group.visible = false;
  return {
    group,
    update(items: ReturnType<typeof actors>, layers: Layers) {
      group.visible = true;
      coverage.visible = layers.coverage;
      slots.forEach((s, i) => {
        const obj = items[i];
        s.group.visible = !!obj;
        s.label.visible=!!obj&&layers.labels;
        if (!obj) return;
        const size =
          obj.name === "Lead vehicle"
            ? [1.9, 4.2, 1.5]
            : obj.name === "Pedestrian"
              ? [0.55, 0.6, 1.7]
              : [0.45, 0.45, 0.8];
        s.group.scale.set(size[0], size[1], size[2]);
        s.group.position.set(obj.x, obj.y, size[2] / 2);
        s.group.rotation.z = obj.angle;
        s.mesh.geometry =
          obj.name === "Lead vehicle"
            ? shapes.vehicle
            : obj.name === "Pedestrian"
              ? shapes.pedestrian
              : shapes.cone;
        s.box.visible=layers.boxes;
        s.label.position.set(obj.x,obj.y,size[2]+1.1);
        if(layers.labels && s.ctx && performance.now()-s.last>200){
          s.last=performance.now();const text=Math.round(obj.range)+" m · "+Math.round(obj.bearing)+"° N";
          if(text!==s.text){s.text=text;s.ctx.fillStyle="#15332e";s.ctx.fillRect(0,0,256,48);s.ctx.fillStyle="white";s.ctx.font="bold 30px sans-serif";s.ctx.textAlign="center";s.ctx.fillText(text,128,35);s.texture.needsUpdate=true;}
        }
        s.mesh.visible = layers.objects;
        s.points.visible = layers.points;
        s.mesh.material.color.setHex(
          obj.name === "Road cone"
            ? 0xe26e24
            : obj.name === "Pedestrian"
              ? 0xad477c
              : 0x167586,
        );
      });
    },
    dispose() {
      edges.dispose();outline.dispose();
      coverage.geometry.dispose();
      coverage.material.dispose();
      Object.values(shapes).forEach((shape) => shape.dispose());
      for (const s of slots) {
        s.texture.dispose();s.label.material.dispose();s.mesh.material.dispose();
        s.points.geometry.dispose();
        s.points.material.dispose();
      }
    },
  };
}
