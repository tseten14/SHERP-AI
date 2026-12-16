shader_type spatial;
render_mode cull_disabled, diffuse_burley, specular_schlick_ggx;
#include "res://ann_arbor/block.gdshaderinc"

global uniform float road_wetness;
global uniform float snow_cover;
global uniform float facade_night;
uniform sampler2D finish : source_color, hint_default_white, filter_linear_mipmap_anisotropic, repeat_enable;
uniform sampler2D aggregate : filter_linear_mipmap_anisotropic, repeat_enable;
uniform vec3 color : source_color;
uniform int kind; // 0 paint, 1 brick, 2 sidewalk, 3 lawn, 4 gray iron, 5 terrain
varying vec3 world;

void vertex() {
	world = (MODEL_MATRIX * vec4(VERTEX,1.)).xyz;
}

void fragment() {
	vec3 sample_color = texture(finish,UV).rgb;
	vec2 p = world.xz;
	float fine = texture(aggregate,p*.62).r;
	float coarse = texture(aggregate,p*.073).r;
	float wet = road_wetness;
	vec3 tint = color;
	if(kind==0){
		float bare = smoothstep(.56,.84,fine*.8+coarse*.42);
		ALBEDO = mix(tint*(.68+.26*coarse),vec3(.075),bare*.72)*(1.-wet*.27);
		ROUGHNESS = .6 + fine*.24 - wet*.34;
		SPECULAR = .54;
		EMISSION = tint * facade_night * .032;
	} else {
		vec3 base = sample_color*tint;
		if(kind==1){
			// Warm aggregate in the mortared commercial setback.
			base = mix(base,vec3(dot(base,vec3(.26,.62,.12))),.34)*1.62;
		} else if(kind==3 || kind==5){
			float slope = 1.-abs(dot(NORMAL,VIEW_MATRIX[1].xyz));
			vec3 turf = mix(vec3(.036,.065,.024),vec3(.157,.181,.065),coarse);
			if (kind==5){
				float near_ground = 1.-smoothstep(21.,72.,length(VERTEX));
				float green = smoothstep(.0,.036,base.g-base.r);
				base = mix(base,mix(vec3(.136,.125,.104),turf,green),near_ground*.68);
			} else {
				base = mix(turf,base,.37);
			}
			base *= 1.-clamp(slope,0.,.4);
		}
		ALBEDO = base*(.74+.26*coarse+.22*fine)*(1.-wet*.46);
		ROUGHNESS = .79 + .15*fine - wet*(.32+.11*coarse);
		if(kind==4){METALLIC=.59;ROUGHNESS-=.21;}
	}
	vec4 block = block_light(p);
	AO = mix(1.,.31+.69*block.r,block.a);
	EMISSION += ALBEDO*vec3(1.,.71,.51)*block.g*block.a*(.58-.52*facade_night);
	ALBEDO = mix(ALBEDO,vec3(.74,.8,.83),snow_cover * smoothstep(.14,.74,coarse+fine*.32));
}
