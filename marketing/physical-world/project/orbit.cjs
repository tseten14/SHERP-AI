const fs = require("node:fs"),
  { ROOT, CACHE } = process.env,
  { chromium } = require(ROOT + "/node_modules/playwright");
(async () => {
  const b = await chromium.launch({
    headless: true,
    args: ["--enable-gpu", "--use-gl=angle", "--use-angle=metal"],
  });
  try {
    const p = await b.newPage();
    p.on("console", (m) => {
      if (m.type() === "error") console.log(m.text());
    });
    await p.route("**/*", (r) => {
      const f = new URL(r.request().url()).pathname.slice(1);
      return f === ""
        ? r.fulfill({ contentType: "text/html", body: "<body></body>" })
        : f === "earth.jpg"
          ? r.fulfill({ path: CACHE + "/earth.jpg" })
          : ["three.module.js", "three.core.js"].includes(f)
            ? r.fulfill({ path: ROOT + "/node_modules/three/build/" + f })
            : r.abort();
    });
    await p.goto("http://render.local/");
    await p.evaluate(async () => {
      const THREE = await import("/three.module.js");
      const renderer = new THREE.WebGLRenderer({
        antialias: true,
        preserveDrawingBuffer: true,
      });
      renderer.setSize(1920, 1080);
      const scene = new THREE.Scene(),
        cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.01, 5);
      cam.position.z = 1;
      const tex = await new THREE.TextureLoader().loadAsync("/earth.jpg");
      tex.wrapS = THREE.RepeatWrapping;
      const mat = new THREE.ShaderMaterial({
        uniforms: { land: { value: tex }, t: { value: 0 } },
        vertexShader: `
varying vec2 v;
void main(){v=uv;gl_Position=vec4(position.xy,0.,1.);}`,
        fragmentShader: `
varying vec2 v;uniform float t;uniform sampler2D land;
float hash(vec2 p){vec3 p3=fract(p.xyx*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
float noise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);}
float fbm(vec2 p){float o=0.,a=.51;for(int i=0;i<8;i++){o+=a*noise(p);p=mat2(1.68,-1.21,1.21,1.68)*p+2.2;a*=.52;}return o;}
void main(){
 float k=t/7.25,nearer=smoothstep(0.,1.,k);
 vec2 uv=(v-.5)*vec2(1.77778,1.);
 float rad=.59+.055*t+pow(k,4.)*3.7+pow(k,14.)*22.;
 vec2 q=(uv-vec2(.28,-.23)*(1.-nearer))/rad;
 float r=length(q),z=sqrt(max(0.,1.-r*r));
 vec3 sun=normalize(vec3(-.85,.56,.13+.49*nearer));
 vec3 n=vec3(q,z);
 float light=dot(n,sun);
 vec3 bg=vec3(.009,.021,.042)+vec3(.028,.068,.115)*pow(max(0.,dot(normalize(vec3(uv,1.)),sun)),4.);
 vec2 stars=floor(v*vec2(1920.,1080.));bg+=step(.99972,hash(stars))*.31;
 vec3 haze=vec3(.22,.56,1.);
 vec3 col=bg+haze*max(.0,light)*(.65*exp(-abs(r-1.)*90.)+.14*exp(-abs(r-1.)*13.));
 if(r<=1.){
 float la=radians(42.277-22.*(1.-nearer)),lo=radians(-83.74-27.*(1.-nearer));
 float y=n.y*cos(la)+n.z*sin(la),p=n.z*cos(la)-n.y*sin(la);
 vec2 st=vec2(.5+(lo+atan(n.x,p))/6.283185,.5+asin(clamp(y,-1.,1.))/3.141593);
 vec3 c=texture2D(land,st).rgb;
 float water=1.-smoothstep(.09,.19,c.g);c=mix(c,vec3(.025,.109,.178)+c*.28,water);
 vec2 w=st*vec2(47.,23.)+vec2(t*.006,0.);
 float f=fbm(w*1.15);float cl=fbm(w*3.5+vec2(3.*f,fbm(w*1.8)*4.));
 float vapour=smoothstep(.45,.76,cl+.29*(f-.5));
 c=mix(c,vec3(.88,.92,.96),vapour);
 c*=.047+1.17*smoothstep(-.22,.85,light);
 c+=vec3(.72,.72,.63)*water*pow(max(0.,dot(n,normalize(sun+vec3(0,0,1)))),55.)*.56;
 c+=haze*(.14+.5*pow(1.-z,1.6))*max(.0,light+.05);
 c+=vec3(.64,.86,1.)*pow(1.-z,6.)*max(.02,light);
 col=mix(c,col,smoothstep(.9985,1.,r));
 }
 float plume=fbm((uv+vec2(.1*t,0.))*3.5/(1.+pow(k,10.)*2.));
 col=mix(col,vec3(.76,.85,.9)*(.4+plume),smoothstep(.755,.99,k)*smoothstep(.12,.6,plume));
 gl_FragColor=vec4(col,1.);
}`,
      });
      scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat));
      window.take = (t) => {
        mat.uniforms.t.value = t;
        renderer.render(scene, cam);
        return renderer.domElement.toDataURL("image/jpeg", 0.98).split(",")[1];
      };
    });
    for (let i = 0; i < 180; i += process.argv.includes("draft") ? 24 : 1)
      fs.writeFileSync(
        CACHE + "/frames/o" + i + ".jpg",
        Buffer.from(await p.evaluate((t) => take(t), i / 24), "base64"),
      );
  } finally {
    await b.close();
  }
})();
