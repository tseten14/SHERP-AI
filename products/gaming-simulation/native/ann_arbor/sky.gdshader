shader_type sky;
uniform sampler2D panorama : filter_linear_mipmap, repeat_enable;
uniform float cloud = 0.;
uniform float dusk = 0.;
uniform float night = 0.;
uniform vec3 sun_direction = vec3(.55,.74,.39);

// Use the local HDRI for radiance. Keep sun glare out of indirect light.
void sky() {
	vec3 sky_color = texture(panorama, SKY_COORDS).rgb;
	float elevation = max(EYEDIR.y,0.);
	float cosine = max(dot(EYEDIR, sun_direction),0.);
	float air = exp(-elevation*5.);
	vec3 horizon = mix(vec3(.61,.72,.84), vec3(1.12,.54,.26),dusk);
	vec3 cloud_bank = mix(vec3(.26,.32,.39), vec3(.72,.76,.78), air);
	vec3 tint = mix(vec3(1.), vec3(1.15,.64,.39),dusk);
	vec3 azure = min(sky_color,vec3(4.))*tint;
	azure = mix(azure,cloud_bank*(.69+.28*dot(azure,vec3(.23,.62,.15))),cloud);
	vec3 twilight = mix(vec3(.012,.022,.057),vec3(.105,.132,.21),air);
	vec3 atmosphere = mix(mix(horizon,azure,smoothstep(.012,.21,elevation)),twilight,night);
	if(AT_CUBEMAP_PASS) {
		// The lower hemisphere approximates ground bounce from the street.
		vec3 ground = mix(vec3(.086,.082,.076),vec3(.009,.012,.017),night);
		COLOR = mix(ground,atmosphere*.76,smoothstep(-.26,.11,EYEDIR.y));
	} else {
		float glow = .32*pow(cosine,14.) + 1.4*pow(cosine,260.);
		float solar_disc = 6.*smoothstep(.99993,.999985,cosine);
		COLOR = atmosphere + (solar_disc+glow)*tint*(1.-night)*(1.-cloud);
	}
}
