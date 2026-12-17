shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_never, fog_disabled;
uniform float phase;
uniform float rain;
varying vec2 plane;

void vertex() {
	plane = VERTEX.xy + vec2(0.,.36);
}

// Convert the two blade positions that pass a point to times within the
// crank cycle. A fresh pass wipes the pane clean, then new droplets collect.
float age(vec2 p) {
	float r = length(p);
	float a = atan(p.y,-p.x);
	if(r<.105 || r>.691 || a<.04 || a>1.72) return 1.;
	float pass = acos(clamp(1.-2.*(a-.04)/1.68,-1.,1.))/6.2831853;
	return min(fract(phase-pass),fract(phase+pass));
}

float hash(vec2 p) {
	vec3 v = fract(p.xyx * vec3(.1031,.11369,.13787));
	v += dot(v,v.yzx+19.19);
	return fract((v.x+v.y)*v.z);
}

vec2 beads(vec2 p, float size, float wet) {
	vec2 cell = p*size;
	float seed = hash(floor(cell));
	vec2 q = fract(cell)-.5 + .56*(vec2(seed,fract(seed*79.))-.5);
	q.y *= .8;
	float d = length(q);
	float r = .05+.16*fract(seed*37.);
	float cover = smoothstep(seed*.87,seed*.87+.13,wet)*(1.-smoothstep(r-.04,r+.04,d));
	float glint = smoothstep(.03,.16,q.y+.4*q.x);
	return vec2(cover,cover*glint);
}

void fragment() {
	float t = min(age(plane-vec2(.56,0.)),age(plane-vec2(-.11,0.)));
	float wet = rain*smoothstep(.045,.91,t);
	vec2 drops = beads(plane,71.,wet)+beads(plane,152.,wet*.75)*.66;
	ALBEDO = vec3(.035,.068,.09)+vec3(1.04,1.19,1.33)*drops.y;
	ALPHA = clamp(.36*drops.x+.31*drops.y,0.,.72);
}
