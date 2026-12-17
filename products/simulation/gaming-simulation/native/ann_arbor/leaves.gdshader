shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;

global uniform float wind_strength;
uniform sampler2D leaves : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform vec4 leaf_tint : source_color;

void vertex(){
	vec3 p = (MODEL_MATRIX*vec4(VERTEX,1.)).xyz;
	float phase = dot(p.xz,vec2(.31,.27));
	float wind = sin(TIME*1.43+phase) + .34*sin(TIME*3.62+phase*2.27+p.y*1.8);
	float flex = smoothstep(1.8,4.2,VERTEX.y);
	VERTEX.xz += vec2(.048,.026)*wind*flex*wind_strength;
}

void fragment(){
	vec4 tex = texture(leaves,UV);
	ALBEDO = tex.rgb * leaf_tint.rgb * COLOR.rgb;
	ALPHA = tex.a;
	ALPHA_SCISSOR_THRESHOLD = .42;
	ROUGHNESS = .81;
	BACKLIGHT = ALBEDO*vec3(.5,.57,.28);
	if(!FRONT_FACING){NORMAL = -NORMAL;}
}
