shader_type spatial;
global uniform float facade_night;
void fragment() {
	ALBEDO = vec3(.68,.62,.48);
	ROUGHNESS = .32;
	EMISSION = vec3(1.,.66,.32)*facade_night*7.;
}
