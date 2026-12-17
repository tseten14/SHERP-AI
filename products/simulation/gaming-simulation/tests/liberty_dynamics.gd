extends SceneTree

# Straight-line, constant-lock and alternating-lock regression baselines.
# 60 Hz Jolt, road surface at y=0. No comparison with an instrumented real car.
const Vehicle = preload("res://free_roam/vehicle.gd")
const Store = preload("res://world/store.gd")
var directory
var failures = []
var results = {}


func _initialize():
	call_deferred("run")


func slab(where, size, slope = 0.):
	var body = StaticBody3D.new()
	var box = BoxShape3D.new()
	box.size = size
	var collider = CollisionShape3D.new()
	collider.shape = box
	body.add_child(collider)
	body.position = where
	body.rotation.x = -slope
	root.add_child(body)


func check(ok, label):
	if not ok:
		failures.append(label)


func trial(kind, wet):
	var name = kind + ("_wet" if wet else "_dry")
	var car = Vehicle.new()
	root.add_child(car)
	car.setup(directory, "sedan-detail")
	car.position = Vector3(600. if kind == "rise" else 0., .2, 0.)
	car.grip = .74 if wet else 1.
	for tick in 90:
		await physics_frame
	check(car.contacts == 4, name + " ground")
	car.throttle = 1.
	var target = 13.4112 # 30 mph
	var elapsed = 0
	while car.speed < target and elapsed < 600:
		await physics_frame
		elapsed += 1
	check(elapsed < 600, name + " acceleration")
	var initial = car.position
	var entry_speed = car.speed
	var peak_slip = 0.
	var peak_yaw = 0.
	var min_contacts = 4
	var total_yaw = 0.
	var previous = car.rotation.y
	var lock_changes = 0
	var side = 0
	var lengths = [INF, -INF]
	for tick in 360:
		car.throttle = clampf((target-car.speed)*.8, 0., 1.)
		match kind:
			"brake":
				car.throttle = 0.
				car.pedal = 1.
			"circle":
				car.steer_input = .39
			"slalom":
				car.steer_input = .42 * sin(tick * TAU / 120.)
		await physics_frame
		var yaw = angle_difference(previous, car.rotation.y)
		previous = car.rotation.y
		total_yaw += yaw
		peak_yaw = maxf(peak_yaw, absf(yaw)*60.)
		if absf(yaw)*60. > .12 and signf(yaw) != side:
			side = signf(yaw)
			lock_changes += 1
		peak_slip = maxf(peak_slip, car.slip)
		min_contacts = mini(min_contacts, car.contacts)
		for i in 4:
			var length = car.mounts[i].y + .34 - car.wheels[i].position.y
			lengths[0] = minf(lengths[0], length)
			lengths[1] = maxf(lengths[1], length)
		if kind == "brake" and car.speed < .60:
			break # End before the shared pedal selects reverse.
	var delta = car.position - initial
	results[name] = {
		"entry_mps": entry_speed, "accel_s": elapsed/60., "displacement_m": delta.length(),
		"rise_m": delta.y, "peak_lateral_slip_mps": peak_slip, "peak_yaw_rad_s": peak_yaw,
		"yaw_rad": total_yaw, "reversals": lock_changes-1, "min_contacts": min_contacts,
		"spring_range_m": lengths
	}
	check(car.global_basis.y.y > .85, name + " upright")
	match kind:
		"brake":
			check(absf(car.speed) < .61 and delta.z > 0, name + " stop")
		"circle":
			check(absf(total_yaw) > 1.5, name + " sustained turn")
		"slalom":
			check(lock_changes >= 6 and delta.z > 40., name + " yaw reversals")
		"rise":
			check(delta.y > 1. and car.contacts >= 3, name + " curb and ramp")
	car.queue_free()
	await physics_frame


func run():
	var dir = Store.root_path().path_join("ann-arbor")
	var data = JSON.parse_string(FileAccess.get_file_as_string(dir.path_join("free-roam.json")))
	directory = dir.path_join(data.directory)
	slab(Vector3(0.,-.5,0.), Vector3(800.,1.,800.))
	# Second strip with a 5 cm lip at z=55 and a 4% rise starting at z=70.
	slab(Vector3(600.,-.5,0.), Vector3(12.,1.,110.))
	slab(Vector3(600.,-.45,62.5), Vector3(12.,1.,15.))
	slab(Vector3(600.,1.55,120.), Vector3(12.,1.,100.1), atan(.04))
	for kind in ["brake","circle","slalom","rise"]:
		for wet in [false,true]:
			await trial(kind,wet)
	check(results.brake_wet.displacement_m > results.brake_dry.displacement_m, "wet braking")
	print("DYNAMICS ", JSON.stringify(results), " failures=", failures)
	quit(0 if failures.is_empty() else 1)
