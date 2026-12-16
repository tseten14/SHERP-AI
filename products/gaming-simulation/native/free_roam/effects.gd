extends Node3D
var rain
var snow
var spray
var dust
var motor
var collision
var age = 0.
var noise = FastNoiseLite.new()


func cloud(color, amount, life, extent, velocity, direction, size):
	var node = GPUParticles3D.new()
	node.amount = amount
	node.lifetime = life
	node.emitting = false
	node.visibility_aabb = AABB(Vector3(-24, -12, -24), Vector3(48, 35, 48))
	var process = ParticleProcessMaterial.new()
	process.emission_shape = ParticleProcessMaterial.EMISSION_SHAPE_BOX
	process.emission_box_extents = extent
	process.direction = direction
	process.initial_velocity_min = velocity * .7
	process.initial_velocity_max = velocity
	process.spread = 14.
	process.gravity = Vector3(0, -1., 0)
	node.process_material = process
	var mesh = BoxMesh.new()
	mesh.size = size
	var mat = StandardMaterial3D.new()
	mat.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	mat.transparency = BaseMaterial3D.TRANSPARENCY_ALPHA
	mat.albedo_color = color
	mesh.material = mat
	node.draw_pass_1 = mesh
	node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(node)
	return node


func setup(car):
	rain = cloud(
		Color(.68, .76, .84, .235),
		750,
		.85,
		Vector3(9, .1, 9),
		16.,
		Vector3.DOWN,
		Vector3(.007, .137, .007)
	)
	snow = cloud(
		Color(.9, .95, 1., .71),
		1050,
		3.8,
		Vector3(13, .4, 15),
		2.6,
		Vector3(.36, -1, .09),
		Vector3.ONE * .039
	)
	snow.process_material.gravity = Vector3(0, -.27, 0)
	spray = cloud(
		Color(.58, .63, .69, .095),
		85,
		.6,
		Vector3(.75, .08, .12),
		2.5,
		Vector3(0, 1, -1),
		Vector3(.027, .015, .023)
	)
	dust = cloud(
		Color(.56, .55, .52, .23),
		40,
		.65,
		Vector3(.72, .05, .12),
		1.5,
		Vector3.UP,
		Vector3(.09, .09, .09)
	)
	motor = cloud(
		Color(.72, .71, .69, .15),
		11,
		.46,
		Vector3(.03, .03, .03),
		1.,
		Vector3.BACK,
		Vector3(.045, .045, .045)
	)
	collision = cloud(
		Color(1, .65, .27, .85),
		12,
		.27,
		Vector3(.05, .05, .1),
		3.,
		Vector3.UP,
		Vector3(.018, .03, .018)
	)
	collision.one_shot = true
	car.body_entered.connect(
		func(_body):
			if car.linear_velocity.length() > 8. and car.contacts < 4:
				collision.restart()
	)
	noise.seed = 241


func step(car, weather, dt, preset):
	var wet = weather in [4, 5, 8, 10]
	var budget = [.35, .65, 1., 1., 1.][preset]
	# Turning emission off lets the last flakes live for another 3.8 seconds.
	# Hide that tail when the player switches to a different weather preset.
	snow.visible = weather == 7
	rain.visible = wet
	spray.visible = wet
	snow.position = car.position + car.linear_velocity * .92 + Vector3(0, 9, 0)
	snow.emitting = weather == 7
	snow.amount_ratio = budget
	rain.amount_ratio = budget * (.36 if weather == 5 else 1.)
	spray.amount_ratio = budget * clampf(absf(car.speed) * .07, .12, 1.)
	age += dt
	rain.position = car.position + Vector3(noise.get_noise_1d(age) * 2., 9., 0)
	rain.emitting = wet
	spray.global_transform = car.global_transform.translated_local(Vector3(0, .24, -1.55))
	spray.emitting = wet and absf(car.speed) > 4 and car.contacts > 0
	dust.transform = spray.transform
	dust.emitting = not wet and car.slip > 2.8 and car.contacts > 0
	motor.global_transform = car.global_transform.translated_local(Vector3(.62, .28, -2.14))
	motor.emitting = not wet and absf(car.speed) < 1.5
	collision.position = car.position + car.basis.z * 2.
