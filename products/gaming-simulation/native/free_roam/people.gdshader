shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;

uniform sampler2D color_map : source_color, filter_linear_mipmap_anisotropic;
uniform sampler2D normal_map : hint_normal, filter_linear_mipmap_anisotropic;
uniform sampler2D surface_map : filter_linear_mipmap;
uniform vec3 jacket : source_color;
uniform vec3 trousers : source_color;
uniform vec3 complexion : source_color;
uniform vec3 hair : source_color;
uniform float stubble;
uniform int cut;

// UV2 holds measurements from the bind pose, so the dye follows the material
// during a stride and never spills onto a hand when it swings past the hips.
void fragment() {
	vec3 base = texture(color_map, UV).rgb;
	float luma = dot(base, vec3(0.2126, 0.7152, 0.0722));
	float rough = texture(surface_map, UV).g;
	float y = UV2.x;
	float side = UV2.y;
	vec3 dye = base;
	float skin = 0.0;
	float cloth = 0.0;
	if (cut < 3) {
		float face = smoothstep(-0.18, -0.10, y) * (1.0 - smoothstep(0.09, 0.14, side));
		float hands = smoothstep(0.46, 0.54, side);
		float warm = smoothstep(0.02, 0.105, base.r - base.g);
		skin = max(face, hands) * warm * smoothstep(0.11, 0.27, base.r);
		// Preserve the source's freckles, stubble, lips, eyes and shaded folds.
		dye = mix(base, base * complexion / vec3(0.665, 0.393, 0.268), skin);
		// The red channel stores depth on the unposed head. The green
		// channel identifies eyeballs independently of their colour.
		float depth = (COLOR.r - 0.4) * 0.2;
		float scalp = smoothstep(0.028, 0.074, y) * (1.0 - smoothstep(0.078, 0.24, luma));
		if (cut != 0) {
			dye = mix(dye, hair * clamp(luma / 0.029, 0.25, 2.4), scalp * 0.88);
		}
		float jaw = 1.0 - smoothstep(-0.037, -0.013, y - side * 0.49);
		float chin = smoothstep(-0.103, -0.069, y) * smoothstep(0.022, 0.078, depth);
		float upper_lip = (1.0 - smoothstep(0.014, 0.029, side)) * (1.0 - smoothstep(0.003, 0.009, abs(y + 0.011)));
		float beard = skin * stubble * max(jaw * chin, upper_lip);
		dye = mix(dye, hair * (0.65 + 0.92 * luma), beard);
		if (y < -0.017 && skin < 0.03) {
			float outer;
			float lower;
			float top_luma;
			float leg_luma;
			if (cut == 0) {
				// Green parka and khaki trousers. Retain boots and zipper.
				outer = 1.0 - smoothstep(0.06, 0.17, luma);
				lower = smoothstep(0.10, 0.22, luma);
				top_luma = 0.038;
				leg_luma = 0.275;
			} else if (cut == 1) {
				// Only dye teal panels, leaving the pack, straps and yoke intact.
				outer = smoothstep(0.024, 0.077, base.b - base.r);
				lower = (1.0 - smoothstep(0.021, 0.043, abs(base.r-base.b))) * smoothstep(0.03, 0.061, luma);
				top_luma = 0.086;
				leg_luma = 0.076;
			} else {
				// Preserve drawcords, trainers and the seams of the hoodie.
				outer = smoothstep(0.078, 0.138, luma) * (1.0 - smoothstep(0.24, 0.46, luma));
				lower = smoothstep(0.036, 0.085, base.b - base.r);
				top_luma = 0.19;
				leg_luma = 0.049;
			}
			outer *= smoothstep(-0.87, -0.79, y);
			lower *= 1.0 - smoothstep(-0.64, -0.53, y);
			if (cut == 0) {
				outer *= 1.0 - smoothstep(0.003, 0.06, base.r - base.g);
			}
			if (cut == 1) {
				lower *= 1.0 - smoothstep(0.009, 0.04, base.r - base.g);
			}
			cloth = max(outer, lower);
			dye = mix(dye, jacket * clamp(luma / top_luma, 0.14, 1.65), outer);
			dye = mix(dye, trousers * clamp(luma / leg_luma, 0.14, 1.6), lower);
		}
	}
	float eyes = smoothstep(0.2, 0.76, COLOR.g);
	dye *= 1.0 - 0.45 * eyes;
	// Soft folds taper away from waist, knees and elbows. Since both
	// coordinates are stored on the skinned mesh they follow the joints.
	float crease = y + side * 0.24;
	float waist = 1.0 - smoothstep(0.02, 0.20, abs(y + 0.545));
	float knee = 1.0 - smoothstep(0.01, 0.145, abs(y + 1.09));
	float sleeve = 1.0 - smoothstep(0.01, 0.11, abs(side - 0.405));
	float fold = sin(crease * 85.0 + 2.7 * sin(side * 22.0 + y * 14.0));
	fold += 0.55 * sin(crease * 164.0 - side * 66.0 + 0.6);
	float near_view = 1.0 - smoothstep(0.005, 0.021, fwidth(crease));
	float amount = cloth * near_view * max(max(waist, knee), sleeve);
	float height = 0.0014 * fold * amount;
	vec3 u = dFdx(VERTEX);
	vec3 v = dFdy(VERTEX);
	vec3 a = cross(v, NORMAL);
	vec3 b = cross(NORMAL, u);
	float det = dot(u, a);
	vec3 slope = dFdx(height) * a + dFdy(height) * b;
	NORMAL = normalize(NORMAL - sign(det) * slope / max(0.00000001, abs(det)));
	ALBEDO = dye * (1.0 + 0.048 * fold * amount);
	ROUGHNESS = mix(clamp(rough * 0.86 + 0.23, 0.57, 0.95), 0.55, skin) - 0.30 * eyes;
	SPECULAR = mix(0.23, 0.34, skin);
	NORMAL_MAP = texture(normal_map, UV).rgb;
	NORMAL_MAP_DEPTH = mix(0.84, 0.48, skin);
}
