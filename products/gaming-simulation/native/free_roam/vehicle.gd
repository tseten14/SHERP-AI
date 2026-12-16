extends RigidBody3D

var radius = .334
const REST = .42
const SPRING = 39000.
const DAMPING = 4100.
const RATIOS = [3.61, 2.09, 1.48, 1.1, .87, .71]
var throttle = 0.
var pedal = 0.
var steer_input = 0.
var handbrake = false
var grip = 1.
var contacts = 0
var slip = 0.
var steering = 0.
var speed = 0.
var gear = 1
var rpm = 850.
var shift_delay = 0.
var spin = 0.
var wheels = []
var mounts = []
var lights = []
var bulbs = []
var lamps_on = false
var indicator = 0
var braking = false
var visual
var model_name = ""
var smoothed_accel = 0.
var lamps = Node3D.new()


func setup(dir, kind):
	if visual:
		visual.free()
	model_name = kind
	visual = load(dir.path_join(kind + ".scn")).instantiate()
	add_child(visual)
	wheels.clear()
	mounts.clear()
	for label in ["FL", "FR", "RL", "RR"]:
		var wheel = visual.find_child("*" + label + "*", true, false)
		if not wheel:
			push_error("Missing wheel " + label + " on " + kind)
			return
		mounts.append(visual.transform * wheel.position)
		wheels.append(wheel)
	radius = mounts[0].y
	mass = 1490. if kind == "sedan-detail" else 1950.
	center_of_mass_mode = RigidBody3D.CENTER_OF_MASS_MODE_CUSTOM
	center_of_mass = Vector3(0, .56, 0)
	continuous_cd = true
	contact_monitor = true
	max_contacts_reported = 6
	collision_layer = 2
	collision_mask = 5
	linear_damp = .025
	angular_damp = .55
	if get_node_or_null("Chassis") == null:
		var col = CollisionShape3D.new()
		col.name = "Chassis"
		var shape = BoxShape3D.new()
		shape.size = Vector3(1.67, .86, 4.27)
		col.shape = shape
		col.position.y = .72
		add_child(col)
		add_child(lamps)
		for side in [-1, 1]:
			var beam = SpotLight3D.new()
			beam.position = Vector3(side * .62, .65, 1.96)
			beam.rotation = Vector3(-.055, PI, 0)
			beam.spot_range = 48.
			beam.spot_angle = 33.
			beam.light_energy = 3.
			beam.light_color = Color("#fff0d5")
			lamps.add_child(beam)
			lights.append(beam)
			for end in [-1, 1]:
				var lamp = MeshInstance3D.new()
				var mesh = BoxMesh.new()
				mesh.size = Vector3(.21, .075, .06)
				lamp.mesh = mesh
				lamp.material_override = StandardMaterial3D.new()
				lamp.position = Vector3(side * .72, .73, end * 2.14)
				lamps.add_child(lamp)
				bulbs.append([lamp, side, end])
	update_lights()


func update_lights():
	for beam in lights:
		beam.visible = lamps_on
	for item in bulbs:
		var blink = indicator == item[1] and Time.get_ticks_msec() % 780 < 390
		var bright = blink or (item[2] < 0 and braking) or lamps_on
		var color = (
			Color("#ffae29") if blink else (Color("#ee342b") if item[2] < 0 else Color("#fff1d7"))
		)
		var material = item[0].material_override
		material.albedo_color = color.darkened(.55 if not bright else .1)
		material.emission_enabled = bright
		material.emission = color


func _physics_process(dt):
	if freeze or wheels.size() != 4:
		return
	var old_speed = speed
	var basis_world = global_transform.basis
	speed = linear_velocity.dot(basis_world.z)
	smoothed_accel = lerpf(smoothed_accel, (speed - old_speed) / dt, .15)
	var reverse = pedal > .05 and speed < .55 and throttle < .05
	var braking_force = throttle if speed < -.7 else (pedal if not reverse else 0.)
	braking = braking_force > .05 or handbrake
	shift_delay = maxf(0., shift_delay - dt)
	var old_gear = gear
	if reverse:
		gear = -1
	elif throttle > .02 and speed > -.7 and gear < 1:
		gear = 1
	if gear > 0 and shift_delay <= 0:
		if rpm > 5050 and gear < RATIOS.size():
			gear += 1
		elif rpm < 1730 and gear > 1:
			gear -= 1
	if gear != old_gear:
		shift_delay = .24
	var ratio = 3.3 if gear < 0 else float(RATIOS[gear - 1])
	rpm = lerpf(
		rpm,
		maxf(830. + throttle * 430., absf(speed) * 60. / (TAU * radius) * ratio * 3.55),
		1. - exp(-dt * 9.)
	)
	var torque = 223. * clampf(1. - absf(rpm - 3400.) / 8000., .46, 1.)
	var drive = (-pedal if reverse else throttle) * torque * ratio * 3.55 * .89 / radius
	if shift_delay > .12:
		drive *= .25
	steering = move_toward(
		steering, steer_input * lerpf(.54, .18, clampf(absf(speed) / 32., 0, 1)), dt * 1.8
	)
	contacts = 0
	slip = 0.
	spin += speed * dt / radius
	for i in 4:
		var mount = mounts[i]
		var anchor = to_global(Vector3(mount.x, mount.y + .34, mount.z))
		var down = -basis_world.y
		var query = PhysicsRayQueryParameters3D.create(
			anchor, anchor + down * (REST + radius + .12), 1, [get_rid()]
		)
		var hit = get_world_3d().direct_space_state.intersect_ray(query)
		var length = REST + .12
		if not hit.is_empty() and hit.normal.dot(basis_world.y) > .4:
			length = maxf(.06, anchor.distance_to(hit.position) - radius)
			var point = hit.position - global_position
			var velocity = (
				linear_velocity + angular_velocity.cross(point - basis_world * center_of_mass)
			)
			var load_n = clampf(
				(REST - length) * SPRING - velocity.dot(hit.normal) * DAMPING, 0., mass * 9.81 * .9
			)
			if load_n > 0:
				contacts += 1
				var direction = (
					basis_world
					. z
					. rotated(basis_world.y, steering if i < 2 else 0.)
					. slide(hit.normal)
					. normalized()
				)
				var lateral = hit.normal.cross(direction)
				var lateral_speed = velocity.dot(lateral)
				var forward_speed = velocity.dot(direction)
				var longitudinal = (
					(drive * .5 if i < 2 else 0.)
					- (
						clampf(forward_speed * mass / (4 * dt), -1., 1.)
						* (
							braking_force * mass * 2.45
							+ (mass * 2.7 if handbrake and i >= 2 else 0.)
						)
					)
				)
				var lateral_force = -lateral_speed * mass * 2.7
				var limit = load_n * grip * (.46 if handbrake and i >= 2 else 1.08)
				var tire_force = Vector2(longitudinal, lateral_force).limit_length(limit)
				apply_force(
					hit.normal * load_n + direction * tire_force.x + lateral * tire_force.y, point
				)
				slip = maxf(slip, absf(lateral_speed))
		var wheel = wheels[i]
		wheel.position.y = mount.y + .34 - length
		wheel.rotation = Vector3(0, steering if i < 2 else 0., 0)
		wheel.rotate_object_local(Vector3.RIGHT, spin)
	apply_central_force(-linear_velocity * linear_velocity.length() * .49)
	update_lights()
