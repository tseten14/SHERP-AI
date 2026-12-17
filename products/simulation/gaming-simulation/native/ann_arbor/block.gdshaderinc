// Linear data, 50 cm texels. Duplicate edges are avoided by using a single
// projected field across the entire route. Black defaults preserve legacy packs.
uniform sampler2D block_field : hint_default_black, filter_linear_mipmap, repeat_disable;
vec4 block_light(vec2 world_xz) {
	vec2 uv = (world_xz * vec2(1.,-1.) + vec2(504.,0.)) / vec2(96.,400.);
	vec2 edge = min(uv,1.-uv) * vec2(96.,400.);
	float weight = smoothstep(0.,12.,min(edge.x,edge.y));
	vec3 field = texture(block_field,uv).rgb;
	return vec4(field,weight*step(.001,field.r+field.g));
}
