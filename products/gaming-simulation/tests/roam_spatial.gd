extends SceneTree

const Streets = preload("res://free_roam/streets.gd")
var checks = 0
var failures = []
var streets = Streets.new()


func _initialize():
	call_deferred("run")


func check(condition, message):
	checks += 1
	if not condition and failures.size() < 10:
		failures.append(message)


func exhaustive(point, radius):
	var result = ""
	for id in streets.intersections:
		var d = streets.intersections[id].distance_to(point)
		if d < radius:
			result = id
			radius = d
	return result


func check_reader():
	var path = "user://test-roads-%d.json" % OS.get_process_id()
	var stream = FileAccess.open(path, FileAccess.WRITE)
	check(stream != null, "temporary storage")
	if stream == null:
		return
	# Span multiple 64 KiB batches and use multibyte names near read boundaries.
	stream.store_line('{"spawn":1,"lanes":[')
	for i in 900:
		var row = {
			"a": [i * 5, 0, 0],
			"b": [i * 5 + 5, 0, 0],
			"next": [i + 1] if i < 899 else [],
			"street": "École — rue %d" % i,
			"end": str(i + 1),
			"control": "stop" if i == 890 else "",
			"edge": i,
			"ordinal": 0,
			"width": 8.,
			"limit": 10.
		}
		stream.store_line(JSON.stringify(row) + ("," if i < 899 else ""))
	stream.store_string("]}")
	stream.close()
	var graph = Streets.new()
	check(graph.read_roads(path) == 1 and graph.lanes.size() == 900, "batched graph")
	check(graph.parallel_lanes.is_empty(), "single lanes allocate no merge arrays")
	check(graph.approaches.get(888, {}).get("setback") == 7., "stop approach and road width")
	for i in graph.lanes.size():
		check(graph.lanes[i].street == "École — rue %d" % i, "lane order or street encoding")
	graph.free()
	DirAccess.remove_absolute(ProjectSettings.globalize_path(path))


func run():
	check_reader()
	root.add_child(streets)
	streets.player = Node3D.new()
	streets.add_child(streets.player)
	for k in 3:
		streets.signal_materials.append(StandardMaterial3D.new())
	# Negative coordinates, near-duplicate controls, equal-distance ties and elevated roads.
	streets.intersections = {
		"first": Vector3(-1, 0, 0), "second": Vector3(1, 0, 0), "upper": Vector3(0, 19, 0)
	}
	for x in range(-24, 25):
		for z in range(-24, 25):
			var id = "%d_%d" % [x, z]
			var p = Vector3(64. * x, 0, 64. * z + 16.)
			streets.intersections[id] = p
			streets.fixtures[id] = Transform3D(Basis.IDENTITY, p)
	streets.index_signals()
	check(streets.near_control(Vector3.ZERO, 2.) == "first", "insertion-order tie")
	check(streets.near_control(Vector3.ZERO, 1.) == "", "exact boundary is outside")
	check(streets.near_control(Vector3(0, 19, 0), 14.) == "upper", "grade separation")
	var rng = RandomNumberGenerator.new()
	rng.seed = 438
	var peak = 0
	for i in 128:
		var p = Vector3(
			rng.randf_range(-1100., 1100.), rng.randf_range(-3., 3.), rng.randf_range(-1100., 1100.)
		)
		var radius = [10., 14., 15., 34.][i % 4]
		peak = maxi(peak, streets.control_cells.get(streets.bucket(p), []).size())
		check(
			streets.near_control(p, radius) == exhaustive(p, radius),
			"indexed search differs at " + str(p)
		)
	check(peak <= 8, "unexpectedly large signal search")
	# Verify live lens creation and retirement across non-adjacent cells.
	for origin in [
		Vector3(0, 0, -104), Vector3(-721, 0, 0), Vector3(1544, 0, -813), Vector3(6000, 0, 0)
	]:
		streets.player.position = origin
		streets.refresh_lights()
		var expected = []
		for id in streets.fixtures:
			if streets.fixtures[id].origin.distance_to(origin) <= 120.:
				expected.append(id)
		check(streets.active_signals.size() == expected.size(), "stale lenses after reset")
		for id in expected:
			check(streets.active_signals.get(id, []).size() == 2, "missing signal " + id)
	streets.cells = {Vector2i(-1, 0): [7, 2], Vector2i(0, 0): [2, 9, 7], Vector2i(3, 0): [3]}
	var local = streets.nearby(Vector3.ZERO)
	check(local == [7, 2, 9], "ordered duplicate-free lane query")
	check(local.is_read_only() and is_same(local, streets.nearby(Vector3.ONE)), "cache reuse")
	check(streets.nearby(Vector3(193, 0, 0)) == [3], "cache refresh on a new bucket")
	check(streets.nearby(Vector3.ZERO) == local, "return to previous lanes")
	print(
		"ROAM_SPATIAL ",
		checks,
		" checks, controls=",
		streets.intersections.size(),
		" sampled peak candidates=",
		peak,
		" failures=",
		failures
	)
	streets.free()
	quit(0 if failures.is_empty() else 1)
