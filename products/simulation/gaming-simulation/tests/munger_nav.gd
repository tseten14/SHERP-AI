extends SceneTree

# Reproduce the disconnected sidewalk query from the Church Street turn.
const People = preload("res://free_roam/people.gd")
const Store = preload("res://world/store.gd")


class ErrorLog:
	extends Logger
	var failed = false

	func _log_error(_function, _file, _line, _code, _rationale, _notify, _type, _traces):
		failed = true


func _initialize():
	AudioServer.set_bus_mute(0, true)
	call_deferred("run")


func run():
	var map = root.world_3d.navigation_map
	NavigationServer3D.map_set_use_async_iterations(map, false)
	NavigationServer3D.map_set_cell_height(map, .125)
	var city = Store.root_path().path_join("ann-arbor")
	var data = JSON.parse_string(FileAccess.get_file_as_string(city.path_join("free-roam.json")))
	var folder = city.path_join(data.directory)
	for x in range(3, 6):
		for y in range(-3, 0):
			var region = NavigationRegion3D.new()
			region.navigation_mesh = load(folder.path_join("%d_%d.res" % [x, y]))
			region.position = Vector3(x * 160, 0, -y * 160)
			root.add_child(region)
	for i in 6:
		await physics_frame
	var start = Vector3(724.6551, 29.79147, 206.5829)
	var goal = Vector3(693.75, 28.7262, 226.6305)
	if NavigationServer3D.map_get_closest_point(map, goal).distance_to(goal) > .1:
		push_error("The fixture no longer covers the disconnected sidewalk")
		quit(1)
		return
	var errors = ErrorLog.new()
	OS.add_logger(errors)
	var path = People.route_to(map, start, goal)
	OS.remove_logger(errors)
	var ok = path.is_empty() and not errors.failed
	print("MUNGER_NAV unreachable sidewalk rejected cleanly=", ok)
	quit(0 if ok else 1)
