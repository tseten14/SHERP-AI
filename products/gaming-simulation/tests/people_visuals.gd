extends SceneTree

const People = preload("res://free_roam/people.gd")
const Store = preload("res://world/store.gd")
const DT = 1. / 60.
var errors = []


func _initialize():
	call_deferred("run")


func check(ok, message):
	if not ok:
		errors.append(message)


func sample_population(people):
	# Exact work counts are the regression gate. Timings include GDScript dispatch
	# and manual pose evaluation for the entire pool on this headless machine.
	var costs = {}
	for distance in [8, 32, 72, 101]:
		var elapsed = []
		for frame in 144:
			var steps = 0
			var start = Time.get_ticks_usec()
			for a in people.agents:
				steps += int(people._pose(a, DT, distance * distance))
			if frame >= 24:
				elapsed.append(Time.get_ticks_usec() - start)
			check(steps == {8: 16, 32: 8, 72: 4, 101: 0}[distance], "unstaggered pool")
		elapsed.sort()
		costs[distance] = elapsed[60]
	return costs


func run():
	var city = Store.root_path().path_join("ann-arbor")
	var catalog = JSON.parse_string(FileAccess.get_file_as_string(city.path_join("free-roam.json")))
	var people = People.new()
	root.add_child(people)
	people.setup(city.path_join(catalog.directory), city, null, null)
	var state = people.rng.state
	var counts = {}
	var rates = {}
	var phases = {}
	for a in people.agents:
		a.node.show()
		rates[a.idle_rate] = true
		phases[a.walk_time] = true
		var start = a.node.transform
		var walking_speed = a.speed
		people.walking(a, true)
		var initial = a.anim.current_animation_position
		var skeleton = a.rig.find_children("*", "Skeleton3D", true, false)[0]
		var calf = skeleton.find_bone("calf_L")
		check(calf >= 0, "calf bone")
		var tick_count = 0
		var steps = 0
		for distance in [8, 32, 72, 101, 8]:
			var count = 0
			var changes = 0
			for frame in 120:
				var before_pose = skeleton.get_bone_pose_rotation(calf)
				count += int(people._pose(a, DT, distance * distance))
				changes += int(before_pose != skeleton.get_bone_pose_rotation(calf))
			check(changes > count / 2 if count else changes == 0, "missing pose updates")
			var expected = {8: 120, 32: 60, 72: 30, 101: 0}[distance]
			check(count == expected, "cadence %s / %s" % [distance, count])
			if distance < 100:
				steps += 120
			var length = a.anim.current_animation_length
			var phase = fposmod(initial + (steps * DT - a.pose_dt) * a.speed / 1.22, length)
			var drift = absf(a.anim.current_animation_position - phase)
			check(minf(drift, length - drift) < .0001, "stride phase %s" % drift)
			counts[distance] = count
			tick_count += count
		check(tick_count == 330, "total evaluations")
		var previous = a.anim.current_animation_position
		people.walking(a, false)
		for frame in 25:
			people._pose(a, DT, 4.)
		check(a.anim.current_animation == "idle", "idle")
		people.walking(a, true)
		check(absf(a.anim.current_animation_position - previous) < .0001, "resumed gait")
		people._face(a, Vector3(.001, 0, -1.), DT)
		var before = a.heading
		people._face(a, Vector3(-.001, 0, -1.), DT)
		check(absf(angle_difference(before, a.heading)) < .005, "short rotation at wrap")
		before = a.heading
		people._face(a, Vector3.RIGHT, DT)
		check(absf(angle_difference(before, a.heading)) <= 5. * DT + .0001, "turn cap")
		check(a.node.transform == start and walking_speed == a.speed, "body changed")
	check(rates.size() > 3 and phases.size() > 8, "synchronized crowd")
	check(people.rng.state == state, "routing RNG changed")
	var costs = sample_population(people)
	print(
		"PEOPLE_VISUALS ",
		JSON.stringify({"calls_per_120": counts, "median_pool_usec": costs, "failures": errors})
	)
	people.free()
	quit(0 if errors.is_empty() else 1)
