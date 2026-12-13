import * as THREE from "three";

// Each axis has six spatially separated slices and one flattened distant view.
// Axes share a local frame, including when a mapped tree is rotated or scaled.
export function foliageSlices(detailed: boolean) {
  const positions: number[] = [],
    uvs: number[] = [],
    axes: number[] = [];
  for (let axis = 0; axis < 3; axis++) {
    function panel(slice: number, bottom: number, top: number, start: number, end: number) {
      for (const [u, v] of [
        [0, bottom],
        [1, bottom],
        [0, top],
        [1, bottom],
        [1, top],
        [0, top],
      ]) {
        const x = u - 0.5,
          y = v - 0.5,
          depth = v === bottom ? start : end;
        positions.push(
          ...(axis === 0
            ? [x, y, depth]
            : axis === 1
              ? [depth, y, -x]
              : [x, depth, -y]),
        );
        uvs.push((slice + u) / 7, 1 - (axis + 1 - v) / 3);
        axes.push(axis);
      }
    }
    if (!detailed) {
      panel(6, 0, 1, 0, 0);
      continue;
    }
    // The photographed stem straddles two depth slices. Drawing both down
    // to ground level splits it at oblique angles. Use the merged atlas
    // column up to the first fork and join the two slices at its centre.
    const fork = axis === 2 ? 0 : 0.32;
    const baseDepth = axis === 0 ? -0.158 : -0.031;
    const forkDepth = axis === 0 ? -0.12 : 0.005;
    if (fork) panel(6, 0, fork, baseDepth, forkDepth);
    for (let slice = 0; slice < 6; slice++) {
      const depth = (slice + 0.5) / 6 - 0.5;
      const stem = axis === 0 ? slice === 1 || slice === 2
        : axis === 1 && (slice === 2 || slice === 3);
      panel(slice, fork, 1, stem ? forkDepth : depth, depth);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setAttribute("sliceAxis", new THREE.Float32BufferAttribute(axes, 1));
  // The source mesh's lowest 2.4% of vertices put the trunk centre at
  // (-.031, -.158) in the normalized bake frame; rotate around the mapped stem.
  geo.translate(0.031, 0, 0.158);
  geo.computeVertexNormals();
  return geo;
}

export function foliageMaterial(
  texture: THREE.Texture,
  wind: { value: number },
  shadow = false,
) {
  const options = { map: texture, side: THREE.DoubleSide, alphaTest: 0.26 };
  const material = shadow
    ? new THREE.MeshDepthMaterial({
        ...options,
        depthPacking: THREE.RGBADepthPacking,
      })
    : new THREE.MeshLambertMaterial(options);
  Object.assign(material, { alphaToCoverage: !shadow });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.windTime = wind;
    shader.vertexShader =
      "attribute float sliceAxis; uniform float windTime; varying float sliceCoverage;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      vec3 center=(modelMatrix*instanceMatrix*vec4(0.,0.,0.,1.)).xyz;
      vec3 towardEye=normalize(cameraPosition-center);
      vec3 horizontalX=normalize(mat3(modelMatrix)*instanceMatrix[0].xyz);
      vec3 horizontalZ=normalize(mat3(modelMatrix)*instanceMatrix[2].xyz);
      vec3 weights=abs(vec3(dot(towardEye,horizontalZ),dot(towardEye,horizontalX),towardEye.y));
      float best=max(weights.x,max(weights.y,weights.z));
      float facing=sliceAxis<.5?weights.x:(sliceAxis<1.5?weights.y:weights.z);
      sliceCoverage=smoothstep(best-.13,best-.015,facing);
      if(sliceCoverage<.002) transformed=vec3(0.);
      else {
        float tip=clamp(position.y+.46,0.,1.);
        transformed.x += tip*tip*(.008*sin(windTime*1.2+instanceMatrix[0].z+position.y*3.)+.003*sin(windTime*2.6+position.x*7.));
      }
    `,
      );
    shader.fragmentShader =
      "varying float sliceCoverage;\n" +
      shader.fragmentShader.replace(
        "#include <alphatest_fragment>",
        "diffuseColor.a *= sliceCoverage;\n#include <alphatest_fragment>",
      );
  };
  return material;
}
