shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;

varying vec2 position;

void vertex() {
	position = (MODEL_MATRIX * vec4(VERTEX,1.)).xz;
}

void fragment() {
	// Long wavelets and shorter wind-driven ripples on the Huron River.
	float a = sin(dot(position,vec2(1.7,4.2)) + TIME * 1.4);
	float b = sin(dot(position,vec2(6.9,-3.8)) + a + TIME * 2.1);
	float c = sin(dot(position,vec2(-2.9,11.3)) + b - TIME * 2.8);
	float gain = 1.0 - smoothstep(15.,120.,length(VERTEX));
	NORMAL = normalize(NORMAL + mat3(VIEW_MATRIX)*vec3(.035*a+.022*b*gain,0.,.048*b+.031*c*gain));
	ALBEDO = mix(vec3(.018,.052,.038), vec3(.026,.075,.070),.5+.5*a);
	ROUGHNESS = .14 + .065*b;
	SPECULAR = .48;
}
