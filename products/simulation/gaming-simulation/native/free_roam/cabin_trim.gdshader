shader_type spatial;
uniform vec3 leather : source_color;
varying vec3 grain;
void vertex() {
	grain = VERTEX;
}
void fragment() {
	vec2 p = vec2(grain.x,grain.y+grain.z)*380.;
	vec3 h = fract(floor(p).xyx*vec3(.1031,.11369,.13787));
	h += dot(h,h.yzx+19.19);
	float noise = fract((h.x+h.y)*h.z)-.5;
	float fade = 1.-smoothstep(.45,1.2,length(fwidth(p)));
	float welt = (1.-smoothstep(.0006,.0015,abs(grain.y-.883))) * step(.32,fract(grain.x*158.));
	ALBEDO = mix(leather*(1.+noise*.46*fade),vec3(.49,.146,.052),welt);
	ROUGHNESS = .57+.15*noise*fade;
	SPECULAR = .29;
}
