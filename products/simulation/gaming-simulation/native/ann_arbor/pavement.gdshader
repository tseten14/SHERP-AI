shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;
#include "res://ann_arbor/block.gdshaderinc"

// R = tire paths, G = gutter, B = resurfacing. Authored in projected metres.
global uniform float road_wetness;
global uniform float facade_night;
global uniform float snow_cover;
uniform sampler2D distress : hint_default_black, filter_linear_mipmap_anisotropic, repeat_disable;
uniform sampler2D surface_color : source_color, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D normal_detail : hint_normal, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D rough_map : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D fractures : filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D weathering : filter_linear_mipmap, repeat_enable;
varying vec2 cell;
varying vec2 metres;

void vertex(){
	cell = vec2(VERTEX.x, -VERTEX.z) / 160.;
	metres = (MODEL_MATRIX * vec4(VERTEX,1.)).xz;
}

void fragment(){
	vec3 marks = texture(distress,cell).rgb;
	vec2 p = metres * .223;
	vec2 q = mat2(vec2(.8,-.6), vec2(.6,.8))*p;
	float close_range = 1.-smoothstep(24.,96.,length(VERTEX));
	vec3 gravel = mix(texture(surface_color, p).rgb,texture(surface_color,q*1.73).rgb,.38);
	float substrate = texture(weathering,q*.22).r;
	float stone = texture(rough_map,p).r;
	float crack = texture(fractures,q*.36).r * close_range;
	float rubber = marks.r * (.68 + .32*stone);
	float curb = marks.g;
	float repaired = marks.b;
	float sealed = max(crack, smoothstep(.62,.81,repaired));
	float depression = dot(texture(surface_color,q*.17).rgb,vec3(.28,.62,.1));
	// The gutter and wheel paths retain a stronger film. Dry islands
	// break up the reflection rather than mirroring the whole carriageway.
	float pool = road_wetness * smoothstep(.21,.48, (.29-depression)*1.5 + curb*.53 + rubber*.36 + substrate*.27);
	vec4 block = block_light(metres);
	// Thin film on slopes, near-still islands in level ruts and at the edge.
	float standing = smoothstep(.42,.73,curb*.78+rubber*.43+.50*substrate+(.25-depression)*.6);
	pool = mix(pool, standing * road_wetness * (.32+.68*block.b),block.a);
	float depth = road_wetness * (.58+.42*pool);
	vec3 base = gravel * vec3(.235,.25,.272) * (.85+.24*substrate);
	base *= (1.-rubber*.32)*(1.-repaired*.5)*(1.-.63*sealed);
	base = mix(base,vec3(.138,.112,.088),curb*(.2+.28*substrate));
	ALBEDO = base*(1.-.68*depth);
	ROUGHNESS = mix(clamp(.61+.27*stone-.12*rubber-.18*sealed,.38,.96),.063+.26*(1.-pool)+.049*stone,road_wetness);
	NORMAL_MAP = texture(normal_detail,p).rgb;
	NORMAL_MAP_DEPTH = (.39+.2*close_range)*(1.-pool*.94)*(1.-.41*depth);
	SPECULAR = .42 + pool*.10;
	ROUGHNESS = mix(ROUGHNESS,.055,pool*block.a);
	CLEARCOAT = depth*.55;
	CLEARCOAT_ROUGHNESS = .38-.29*pool;
	AO = 1.-.3*curb-.24*sealed;
	AO *= mix(1.,.39+.61*block.r,block.a);
	EMISSION = ALBEDO*vec3(1.,.69,.48)*block.g*block.a*(.55-.46*facade_night);
	// Cast iron and its pavement cut are visual details on the existing
	// surface. Exclude gutters and fade subpixel tread instead of drawing a decal.
	vec2 lid = (fract((metres + vec2(4.3,11.2))/vec2(9.7,30.1))-.5)*vec2(9.7,30.1);
	float r = length(lid);
	float aa = max(.003,fwidth(r)*.64);
	float casing = (1.-smoothstep(.356-aa,.356+aa,r)) * close_range * (1.-smoothstep(.05,.26,curb));
	float groove = 1.-smoothstep(.009,.009+aa,abs(r-.301));
	vec2 diamonds = abs(fract(mat2(vec2(.8,-.6),vec2(.6,.8))*lid*16.)-.5);
	float knurl = (1.-smoothstep(.13,.21+15.*aa, min(diamonds.x,diamonds.y))) * (1.-smoothstep(.013,.04,aa));
	float iron = (.047+.025*knurl)*(1.-.77*groove);
	ALBEDO = mix(ALBEDO,vec3(iron,iron*.94,iron*.87),casing);
	METALLIC = .72*casing;
	ROUGHNESS = mix(ROUGHNESS, .52-.31*depth,casing);
	float snow = snow_cover * smoothstep(.0,.62,stone*.58+substrate*.36+.5*curb-.72*rubber);
	ALBEDO = mix(ALBEDO,vec3(.72,.78,.84),snow);
	ROUGHNESS = mix(ROUGHNESS,.92,snow);
}
