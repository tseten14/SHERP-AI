shader_type sky;
uniform sampler2D panorama : filter_linear_mipmap, repeat_enable;

uniform vec3 weather_tint = vec3(1.0);

void sky() {
	vec3 sample_color = texture(panorama, SKY_COORDS).rgb;
	if (AT_CUBEMAP_PASS) {
		COLOR = min(sample_color, vec3(4.0)) * 0.52 * weather_tint;
	} else {
		// Blend away the source site's landscape below the cloud deck.
		float sky_weight = smoothstep(0.03, 0.12, EYEDIR.y);
		vec3 haze = vec3(0.62, 0.69, 0.76);
		vec3 sky_color = min(sample_color * 1.15,vec3(6.));
		COLOR = mix(haze,sky_color,sky_weight) * weather_tint;
	}
}
