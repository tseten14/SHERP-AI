// Offline representation trial over the same released 3DEP/NAIP sample used by the app.
import { chromium } from "playwright";
import { readFile, writeFile } from "node:fs/promises";
const data = await readFile(
  new URL(
    "../../apps/web/public/realworld/capture/canopy.bin",
    import.meta.url,
  ),
);
const browser = await chromium.launch({
  headless: true,
  args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
});
try {
  const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
  const results = [];
  for (const gaussian of [false, true]) {
    await page.setContent(
      '<canvas width="960" height="540" style="position:fixed;inset:0"></canvas>',
    );
    const sample = await page.evaluate(
      ({ encoded, gaussian }) => {
        const gl = document
          .querySelector("canvas")
          .getContext("webgl2", {
            antialias: true,
            preserveDrawingBuffer: true,
          });
        const bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
        const count = bytes.length / 9,
          view = new DataView(bytes.buffer);
        const vertices = new Float32Array(count * 6),
          indices = new Uint32Array(count),
          depths = new Float32Array(count);
        for (let i = 0; i < count; i++) {
          const p = i * 9,
            n = i * 6;
          vertices[n] = (view.getUint16(p, true) / 65535 - 0.5) * 550;
          vertices[n + 1] = view.getUint16(p + 4, true) / 100;
          vertices[n + 2] = (view.getUint16(p + 2, true) / 65535 - 0.5) * 545;
          for (let c = 0; c < 3; c++)
            vertices[n + 3 + c] = bytes[p + 6 + c] / 255;
          indices[i] = i;
        }
        const program = gl.createProgram();
        for (const [type, source] of [
          [
            gl.VERTEX_SHADER,
            `#version 300 es
        layout(location=0) in vec3 pos;layout(location=1) in vec3 col;
        uniform float angle;uniform float widthScale;out vec3 color;
        void main(){
          vec3 p=vec3(pos.x*cos(angle)+pos.z*sin(angle),pos.y-12.,-pos.x*sin(angle)+pos.z*cos(angle));
          float y=.86*p.y-.51*p.z;float depth=340.-(.51*p.y+.86*p.z);
          gl_Position=vec4(p.x*1.35,y*2.4,depth*.99-1.,depth);
          gl_PointSize=clamp(widthScale/depth,1.,36.);color=col;
        }`,
          ],
          [
            gl.FRAGMENT_SHADER,
            `#version 300 es
        precision highp float;in vec3 color;out vec4 outColor;
        void main(){vec2 q=2.*gl_PointCoord-1.;float r=dot(q,q);if(r>1.)discard;
        outColor=vec4(color,${gaussian ? "exp(-3.*r)*.90" : "1."});}`,
          ],
        ]) {
          const shader = gl.createShader(type);
          gl.shaderSource(shader, source);
          gl.compileShader(shader);
          if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
            throw Error(gl.getShaderInfoLog(shader));
          gl.attachShader(program, shader);
        }
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS))
          throw Error(gl.getProgramInfoLog(program));
        gl.useProgram(program);
        const heading = gl.getUniformLocation(program, "angle");
        gl.uniform1f(
          gl.getUniformLocation(program, "widthScale"),
          gaussian ? 1900 : 900,
        );
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
        for (let j = 0; j < 2; j++) {
          gl.enableVertexAttribArray(j);
          gl.vertexAttribPointer(j, 3, gl.FLOAT, false, 24, j * 12);
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.DYNAMIC_DRAW);
        if (gaussian) {
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        } else gl.enable(gl.DEPTH_TEST);
        const pixel = new Uint8Array(4),
          frameTimes = [],
          sortTimes = [];
        gl.clearColor(0.38, 0.42, 0.44, 1);
        for (let frame = 0; frame < 55; frame++) {
          const start = performance.now(),
            angle = 0.35 + frame * 0.0018;
          if (gaussian) {
            const a = Math.sin(angle),
              b = Math.cos(angle);
            for (let i = 0; i < count; i++)
              depths[i] =
                0.51 * vertices[i * 6 + 1] +
                0.86 * (-vertices[i * 6] * a + vertices[i * 6 + 2] * b);
            indices.sort((i, j) => depths[i] - depths[j]);
            gl.bufferSubData(gl.ELEMENT_ARRAY_BUFFER, 0, indices);
          }
          const sorted = performance.now();
          gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
          gl.uniform1f(heading, angle);
          gl.drawElements(gl.POINTS, count, gl.UNSIGNED_INT, 0);
          gl.readPixels(480, 270, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          if (frame >= 5) {
            frameTimes.push(performance.now() - start);
            sortTimes.push(sorted - start);
          }
        }
        const percentile = (v, n) =>
          +v.sort((a, b) => a - b)[Math.ceil(v.length * n) - 1].toFixed(2);
        const ext = gl.getExtension("WEBGL_debug_renderer_info");
        return {
          representation: gaussian
            ? "CPU depth-sorted isotropic Gaussian kernels"
            : "depth-tested opaque survey points",
          points: count,
          draws: 1,
          gpuPayloadBytes: vertices.byteLength + indices.byteLength,
          samples: frameTimes.length,
          synchronizedP50ms: percentile(frameTimes, 0.5),
          synchronizedP95ms: percentile(frameTimes, 0.95),
          depthOrderP95ms: percentile(sortTimes, 0.95),
          renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null,
        };
      },
      { encoded: data.toString("base64"), gaussian },
    );
    results.push(sample);
    await page.screenshot({
      path: new URL(
        gaussian ? "prototype-gaussian.jpg" : "prototype-opaque.jpg",
        import.meta.url,
      ).pathname,
      type: "jpeg",
      quality: 82,
    });
  }
  await writeFile(
    new URL("prototype-results.json", import.meta.url),
    JSON.stringify(results, null, 2) + "\n",
  );
  console.log(results);
} finally {
  await browser.close();
}
