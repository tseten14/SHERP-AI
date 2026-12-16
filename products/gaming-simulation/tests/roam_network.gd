extends SceneTree

const Streets = preload("res://free_roam/streets.gd")
const Store = preload("res://world/store.gd")


func _initialize():
	var street = Streets.new()
	var failed = []
	for sec in 380:
		street.elapsed = float(sec) / 10.
		var a = street.light("62486064", Vector3.FORWARD)
		var b = street.light("62486064", Vector3.RIGHT)
		if a < 2 and b < 2:
			failed.append("conflicting traffic phase")
		if street.walk_signal("62486064") and (a != 2 or b != 2):
			failed.append("conflicting walk phase")
	var dir = Store.root_path().path_join("ann-arbor")
	var file = JSON.parse_string(FileAccess.get_file_as_string(dir.path_join("free-roam.json")))
	var catalog = JSON.parse_string(
		FileAccess.get_file_as_string(dir.path_join(file.directory).path_join("roads.json"))
	)
	var source = JSON.parse_string(FileAccess.get_file_as_string(dir.path_join("lanes.json"))).lanes
	for i in catalog.lanes.size():
		var l = catalog.lanes[i]
		for to in l.next:
			if source[i].exit != source[int(to)].entry or source[i].entry == source[int(to)].exit:
				failed.append("disconnected or reversed edge")
	var scenic = load(dir.path_join(file.directory).path_join("-3_1.res"))
	if scenic == null or scenic.get_polygon_count() < 1:
		failed.append("empty Main Street navmesh")
	street.free()
	print("ROAM_NETWORK ", catalog.lanes.size(), " lanes, 380 signal samples, failures=", failed)
	quit(0 if failed.is_empty() else 1)
