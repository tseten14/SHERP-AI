shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;

global uniform float facade_night;
uniform sampler2D wall : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D rooms : source_color, filter_linear_mipmap, repeat_disable;
uniform int style;
varying flat float address;
varying flat float shop_finish;

// Keep an entire plane's masonry in the same family. Depth varies by 12 cm
// inside the recessed windows. Quantizing to metres limits that influence.
void vertex() {
	shop_finish = UV2.y;
	vec3 p = (MODEL_MATRIX * vec4(VERTEX, 1.)).xyz;
	vec3 n = MODEL_NORMAL_MATRIX * NORMAL;
	address = floor(dot(p.xz, n.xz) + .5) + floor(n.x * 24.) * 7.;
}

float variation(vec2 cell) {
	vec3 p = fract(cell.xyx * vec3(.1031, .1030, .0973));
	p += dot(p, p.yzx + 33.33);
	return fract((p.x + p.y) * p.z);
}

float pane(vec2 p, vec2 half_size, vec2 aa) {
	vec2 edge = 1. - smoothstep(half_size - aa, half_size + aa, abs(p));
	return edge.x * edge.y;
}

// UV masks follow the individual local façade rasters. Original curtains,
// shop displays, and door labels remain visible under the reflective finish.
void fragment() {
	vec3 base = texture(wall, UV).rgb;
	vec2 p = fract(UV);
	float footprint = max(fwidth(UV.x), fwidth(UV.y));
	vec2 aa = clamp(fwidth(UV) * .65, vec2(.001), vec2(.023));
	vec2 bay = vec2(fract(p.x * 3.) - .5, p.y - .51);
	float glass;
	float sash = 0.;
	float column = floor(p.x * 3.);
	if (style == 0) {
		glass = pane(bay, vec2(.247, .28), aa * vec2(3., 1.));
		sash = 1. - smoothstep(.005, .009 + aa.y, min(abs(p.y-.367), abs(p.y-.585)));
	} else if (style == 1) {
		// Arched upper sash. The outer windows sit closer to the corners.
		bay.x -= (column - 1.) * .076;
		float arch = length(vec2(bay.x/.145, min(bay.y+.20, 0.)/.076));
		glass = (1.-smoothstep(.94, 1.04+aa.x, arch)) * (1.-smoothstep(.266, .282+aa.y, bay.y));
		sash = 1. - smoothstep(.005, .011+aa.y, abs(bay.y));
	} else if (style == 2) {
		glass = pane(bay, vec2(.454, .276), aa * vec2(3., 1.));
	} else if (style == 3) {
		glass = pane(p - vec2(.392, .471), vec2(.324, .261), aa);
		glass += pane(p - vec2(.845, .555), vec2(.046, .178), aa);
	} else if (style == 4) {
		glass = pane(p - vec2(.499, .499), vec2(.43, .278), aa);
	} else {
		glass = pane(p - vec2(.399, .511), vec2(.284, .248), aa);
		glass += pane(p - vec2(.827, .555), vec2(.03, .149), aa);
	}
	// Keep the low-resolution night silhouette on the distant mesh. Fade
	// individual panes as they approach one pixel across.
	glass *= (1. - sash) * (1. - smoothstep(.075, .205, footprint));
	float facade = variation(vec2(address, float(style) + .34));
	// Calculate a stable tenant per upper window or shop, not per third of
	// a storefront. The two display cases beside one entrance share a lamp.
	vec2 unit = vec2(address + floor(UV.x) * 3., floor(UV.y));
	if (style < 3) unit.x += column;
	float tenant = variation(unit);
	float warm = variation(unit + vec2(1.7, 9.));
	// A discrete selection of occupied rooms. No runtime lights, viewports,
	// extra reflection passes or emissive masks on the opaque brickwork.
	float lit = step(style < 3 ? .66 : .29, tenant) * facade_night;
	vec3 stone = base * mix(vec3(.69,.64,.66), vec3(1.17,1.14,1.07), facade);
	// Mineral limewash leaves the brick courses legible. A plane-wide
	// palette avoids alternating paint at the seam between repeated tiles.
	if (style == 0 || style == 1) {
		float mineral = dot(base, vec3(.30, .58, .12));
		vec3 plaster = mineral * (style == 0 ? vec3(1.66,1.48,1.21) : vec3(.72,.74,.77));
		stone = mix(stone, plaster, .77 * (1.-smoothstep(.14,.34,facade)));
	}
	// A fixed 4x4 local atlas supplies apartment, office, reflected and
	// retail views. Only the masked glass sees these samples. For an oblique
	// view reveal a little more of the room along the façade's tangent.
	float room = floor(variation(unit + vec2(4.3, 6.1)) * 4.);
	float row = style >= 3 ? 3. : (style == 2 ? 1. : 0.);
	if (style < 3 && tenant < .21) row = 2.;
	float pane_width = style == 0 ? .49 : (style == 1 ? .29 : .91);
	vec2 span = style < 3 ? vec2(pane_width/3., .56) : vec2(.65,.54);
	vec2 local = style < 3 ? vec2(bay.x/3., bay.y) : p - vec2(.39,.47);
	float display_case = 1.;
	if (style == 4) {
		// Preserve the double doors, pull handles, rails and transom.
		float right = step(.5,p.x);
		local = p - vec2(.224 + right * .553,.562);
		span = vec2(.318,.401);
		display_case = pane(local, span*.48, aa);
		room = mod(room+right,4.);
	} else if (style == 3 || style == 5) {
		display_case = pane(local, span*.474, aa);
	}
	vec3 eye = mat3(INV_VIEW_MATRIX) * VIEW;
	vec3 normal = mat3(INV_VIEW_MATRIX) * NORMAL;
	vec2 offset = vec2(dot(eye.xz, vec2(normal.z,-normal.x)), -eye.y);
	vec2 atlas_uv = (vec2(room, row) + .5 + clamp(.78*local/span - .087*offset, vec2(-.452), vec2(.452))) * .25;
	vec3 interior = textureGrad(rooms, atlas_uv, .195*dFdx(UV)/span, .195*dFdy(UV)/span).rgb;
	vec3 tint = mix(vec3(.58,.75,1.06), vec3(1.09,.88,.66), warm);
	float weight = style == 2 ? .56 : .83;
	weight *= display_case * (1. - smoothstep(.027,.114,footprint));
	vec3 window = mix(base, interior, weight) * tint * mix(.56, .97, tenant);
	if (style < 3) {
		// Slightly varied blind heights inside upper glazing. Analytic
		// filtering removes the weave long before it can shimmer.
		float drop = mix(.30, .723, warm);
		float shade = step(.70, variation(unit + vec2(2.,4.))) * (1.-smoothstep(drop-aa.y, drop+aa.y, p.y));
		float slats = 1. + .11 * cos(p.y * 170.) * (1.-smoothstep(.008,.025,footprint));
		window = mix(window, vec3(.245,.21,.157) * slats, shade * .74);
		window *= .68 + .32 * smoothstep(.21, .35, p.y);
	} else {
		// Alternate painted timbers and retained oak by tenant. Keep original
		// hardware and wood grain in the diffuse surface.
		float grain = dot(stone, vec3(.30,.58,.12));
		vec3 timber = warm < .55 ? vec3(.16,.33,.29) : vec3(.46,.25,.20);
		if (style == 4) stone = mix(stone, grain * timber, .86 * step(.34,tenant));
		window *= .5 + .5 * smoothstep(.31,.55,p.y);
		// UV2 only exists on the full city's surveyed shopfronts. Keep
		// the original letterforms, handles and window-interior relief.
		if (shop_finish > .5) {
			float paint = variation(vec2(shop_finish,.6));
			vec3 stain = vec3(.32,.28,.24);
			if (paint < .25) stain = vec3(.059,.064,.069);
			else if (paint < .48) stain = vec3(.106,.204,.161);
			else if (paint < .70) stain = vec3(.68,.623,.49);
			else if (paint < .82) stain = vec3(.44,.113,.055);
			else stain = vec3(.126,.175,.237);
			if (shop_finish == 1.) stain=vec3(.079,.148,.186);
			if (shop_finish == 2.) stain=vec3(.070,.058,.048);
			if (shop_finish == 3.) stain=vec3(.723,.685,.597);
			if (shop_finish == 4.) stain=vec3(.068,.142,.096);
			float bronze = clamp((base.r-base.b)*4.,0.,1.);
			vec3 painted = stain * clamp(grain*5.1+.066,.06,1.24);
			stone = mix(stone,painted,.81+.15*bronze);
			window = mix(window,interior*tint,.44*display_case);
			float pane_edge=1.-smoothstep(.006,.011+aa.x,abs(fract(p.x*(paint>.52 ? 6.:4.))-.5)/5.);
			glass *= 1.-pane_edge*step(.27,paint)*.88*display_case;
		}
	}
	ALBEDO = mix(stone, window, glass);
	ROUGHNESS = mix(.85, .16 + .13*tenant, glass);
	SPECULAR = mix(.34, .75, glass);
	METALLIC = .09 * glass;
	vec3 lamp = mix(vec3(1.,.49,.23), vec3(.91,.82,.69), warm);
	// Hold the edges of a shop in shadow and let the existing fixtures
	// show through instead of lighting the entire rectangle uniformly.
	float falloff = 1. - .48 * smoothstep(.28,.55, length(local/span));
	EMISSION = lamp * (window * 2.1 + .054) * glass * lit * falloff;
}
