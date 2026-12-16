shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

// These three mipmapped maps come from the installed city, never a map service.
uniform sampler2D brick : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D ashlar : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D rooms : source_color, filter_linear_mipmap, repeat_disable;
global uniform float facade_night;
global uniform float road_wetness;
global uniform float snow_cover;
varying vec3 position;
varying vec3 axis;
varying vec3 rise;
varying flat int finish;
varying flat float seed;

void vertex() {
	position = (MODEL_MATRIX * vec4(VERTEX, 1.)).xyz;
	vec3 outward = MODEL_NORMAL_MATRIX * NORMAL;
	axis = abs(outward.y) < .98 ? normalize(cross(vec3(0.,1.,0.), outward)) : vec3(1.,0.,0.);
	rise = cross(outward, axis);
	finish = int(UV2.x + .5);
	seed = UV2.y;
}

float hash(float n) {
	vec3 p = fract(vec3(n, n * .715, n) * vec3(.1031, .1030, .0973));
	p += dot(p, p.yzx + 33.33);
	return fract((p.x + p.y) * p.z);
}

float line(float d, float width, float aa) {
	return 1. - smoothstep(width - aa, width + aa, d);
}

void fragment() {
	vec2 plan = vec2(dot(position, axis), -dot(position, rise));
	vec3 across = mat3(VIEW_MATRIX) * axis;
	vec3 vertical = mat3(VIEW_MATRIX) * rise;
	vec2 look = vec2(dot(VIEW,across), dot(VIEW,vertical));
	vec2 edge = min(UV, 1.-UV);
	vec2 aa = clamp(fwidth(UV)*.56, vec2(.0001), vec2(.12));
	vec3 paint = vec3(.017, .019, .023);
	float rough = .5;
	float metal = .0;
	float occlusion = 1.;
	vec3 light = vec3(0.);
	if (finish <= 1 || finish == 6 || finish == 7) {
		bool masonry = finish == 0 || finish == 6;
		vec3 sample_map = masonry ? texture(brick, plan/3.15).rgb : texture(ashlar, plan/3.9).rgb;
		paint = masonry ? vec3(.33,.119,.062) : vec3(.77,.693,.584);
		paint *= (.31 + sample_map.r * 1.09) * (.96 + .08 * hash(floor(plan.x*.91)));
		if (finish == 6) {
			// Framed, brick spandrel panels between stacked window pairs.
			vec2 q = abs(vec2(fract(UV.x * 2.),UV.y) - .5);
			vec2 grad = aa * vec2(2.,1.);
			float key = max(line(abs(q.x-.263),.044,grad.x)*step(q.y,.293),
				line(abs(q.y-.264),.044,grad.y)*step(q.x,.302));
			paint = mix(paint,vec3(.713,.617,.486),key);
		}
		if (finish == 7) {
			float bevel = sin(UV.x * 100.531);
			paint *= .98+.059*bevel*(1.-smoothstep(.01,.031,aa.x));
		}
		vec2 bump = sample_map.gb * 2.-1.;
		NORMAL = normalize(NORMAL + (bump.x * across - bump.y * vertical) * (masonry ? .56 : .18));
		rough = (masonry ? .89 : .76) - .17 * road_wetness;
	} else if (finish == 2 || finish == 8) {
		// Glazed paired sashes and the entrance use the city interior atlas.
		vec2 local = clamp((UV-.5)*.91 - look*.169, vec2(-.48), vec2(.48));
		float tenant = hash(seed + 31.);
		float warmth = hash(seed + 5.);
		float row = finish == 8 ? 3. : (tenant < .26 ? 2. : 0.);
		vec2 cell = vec2(floor(4.*hash(seed)),row);
		vec3 room = textureGrad(rooms, (cell + vec2(.5+local.x,.5-local.y))*.25,
			.23*dFdx(UV), .23*dFdy(UV)).rgb;
		float cover = step(.49,tenant) * smoothstep(.0,.018,UV.y-.23-.74*warmth);
		vec3 blind = vec3(.49,.43,.365) * (.94+.055*cos(UV.y*159.)*(1.-smoothstep(.005,.017,aa.y)));
		room = mix(room,blind,cover*.85);
		if (finish == 8) {
			// One lobby, with a darker recessed vestibule behind the glazing.
			vec2 lobby = vec2(.5+dot(position.xz-vec2(-45.605,361.828),axis.xz)*.111,
				(position.y-24.47)*.296);
			lobby = clamp(lobby-.35*look,vec2(.033),vec2(.967));
			room = textureGrad(rooms, (vec2(2.,4.)+vec2(lobby.x,-lobby.y))*.25,
				.25*dFdx(lobby), .25*dFdy(lobby)).rgb * vec3(.81,.67,.55);
		}
		float mullion = line(min(edge.x,edge.y),.026,max(aa.x,aa.y));
		if (finish == 2) {
			mullion = max(mullion,line(abs(fract(UV.x*2.)-.5),.013,aa.x*2.));
			mullion = max(mullion,line(abs(UV.y-.776),.009,aa.y));
		}
		float lit = (finish == 8 ? 1. : step(.47,warmth)) * facade_night;
		float sky = smoothstep(-.15,.37,-look.y);
		vec3 reflected = mix(vec3(.017,.029,.043),vec3(.074,.136,.22),sky);
		float grazing = pow(1.-max(dot(VIEW,NORMAL),0.),3.);
		paint = mix(room*(.31 + .44*warmth),reflected, .36 + .29*grazing);
		paint = mix(paint,vec3(.24,.235,.202),mullion);
		occlusion = .55+.45*smoothstep(.0,.11,min(edge.x,edge.y));
		light = (1.-mullion)*lit * (room+.1) * vec3(1.68,1.,.45);
		rough = mix(.126,.43,mullion);
		metal = mix(.25,.41,mullion);
	} else if (finish == 3) {
		float seam = line(abs(fract(plan.x*2.4)-.5),.05,min(fwidth(plan.x)*1.25,.5));
		paint = vec3(.58,.574,.536) * (1.-.49*seam);
		metal = .43;
		rough = .46-.18*road_wetness;
	} else if (finish == 4) {
		float grain = texture(ashlar,plan*vec2(1.8,.16)).r;
		paint = vec3(.86,.408,.068) * (.75+.39*grain);
		metal = .34;
		rough = .31;
	} else if (finish == 10) {
		paint = vec3(.587,.382,.19);
		metal = .85;
		rough = .215;
	} else if (finish == 11) {
		paint = vec3(.069,.053,.028)*texture(brick,plan*1.2).r;
		rough = .96;
	} else if (finish == 12) {
		paint = mix(vec3(.012,.025,.006),vec3(.224,.343,.051),UV.y);
		rough = .82;
	} else if (finish == 5) {
		paint = vec3(.72,.664,.546);
		light = vec3(3.,1.71,.72) * facade_night;
	} else {
		metal = .45;
		rough = .37;
	}
	float up = (mat3(INV_VIEW_MATRIX)*NORMAL).y;
	ALBEDO = mix(paint * occlusion,vec3(.77,.797,.826),snow_cover*smoothstep(.64,.93,up));
	EMISSION = light;
	METALLIC = metal;
	ROUGHNESS = rough;
}
