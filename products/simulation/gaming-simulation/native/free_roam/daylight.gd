extends RefCounted

# Elevation, azimuth, direct color, direct power, skylight, fog density,
# fog color, cloud, dusk, night, wet film, wind. Azimuth follows Godot Y.
const STATES = [
	[-49, -65, "#ffeed6", 1.48, .53, .00064, "#aabccd", .04, 0., 0., 0., .33],
	[-58, -45, "#edf4ff", .46, .69, .0015, "#a3b5be", .78, 0., 0., 0., .55],
	[-12, -76, "#ffc180", 1.34, .48, .00146, "#edb781", .03, 1., 0., 0., .24],
	[-25, 110, "#9bb7e7", .11, .48, .0021, "#283b5b", .14, 0., 1., 0., .27],
	[-46, -45, "#dae5ee", .28, .61, .004, "#98a6af", .94, 0., 0., 1., .93],
	[-32, -67, "#e1e8f3", .36, .64, .0021, "#a2b4c8", .74, 0., 0., .63, .55],
	[-22, -32, "#d8e5ea", .24, .7, .021, "#b0bec3", 1., 0., 0., .14, .14],
	[-36, -34, "#cfdeed", .32, .81, .006, "#bfccd8", .92, 0., 0., .21, .52],
	[-18, 112, "#85a5d7", .085, .54, .0034, "#273953", .9, 0., 1., 1., .82],
	[-3, -77, "#f99572", .42, .63, .0024, "#a98786", .18, .93, .38, 0., .21],
	[-5, -77, "#ffb174", .34, .55, .0029, "#8c7882", .52, .96, .64, 1., .76]
]


static func apply(index, sun, env):
	var s = STATES[index]
	sun.rotation_degrees = Vector3(s[0], s[1], 0)
	sun.light_color = Color(s[2])
	sun.light_energy = s[3]
	sun.shadow_blur = 1.25 + s[7] * .76
	sun.light_angular_distance = .44 if s[7] < .3 else 0.
	env.background_energy_multiplier = 1.
	env.ambient_light_source = Environment.AMBIENT_SOURCE_SKY
	env.ambient_light_sky_contribution = .87
	env.ambient_light_color = Color("#b0c3d6").lerp(Color("#263550"), s[9])
	env.ambient_light_energy = s[4]
	env.fog_density = s[5]
	env.fog_light_color = Color(s[6])
	env.fog_sky_affect = .18
	env.fog_sun_scatter = .22 * (1. - s[7])
	var sky = env.sky.sky_material
	sky.set_shader_parameter("cloud", s[7])
	sky.set_shader_parameter("dusk", s[8])
	sky.set_shader_parameter("night", s[9])
	sky.set_shader_parameter("sun_direction", sun.basis.z)
	RenderingServer.global_shader_parameter_set("facade_night", maxf(s[9], s[8] * .22))
	RenderingServer.global_shader_parameter_set("road_wetness", s[10])
	RenderingServer.global_shader_parameter_set("wind_strength", s[11])
	RenderingServer.global_shader_parameter_set("snow_cover", .82 if index == 7 else 0.)
