extends SceneTree
const People = preload("res://free_roam/people.gd")
const Store = preload("res://world/store.gd")
var regions = {}
var frames = 0


func _initialize():
	call_deferred("prepare")


func prepare():
	var data = Store.root_path().path_join("ann-arbor")
	var catalog = JSON.parse_string(FileAccess.get_file_as_string(data.path_join("free-roam.json")))
	var folder = data.path_join(catalog.directory)
	NavigationServer3D.map_set_use_async_iterations(root.world_3d.navigation_map, false)
	for x in range(-4, -1):
		for y in range(0, 3):
			var key = "%d_%d" % [x, y]
			var region = NavigationRegion3D.new()
			region.navigation_mesh = load(folder.path_join(key + ".res"))
			region.position = Vector3(x * 160, 0, -y * 160)
			root.add_child(region)
			regions[key] = region
	physics_frame.connect(test_routes)


func test_routes():
	frames += 1
	if frames < 8:
		return
	physics_frame.disconnect(test_routes)
	var map = root.world_3d.navigation_map
	var samples = []
	for key in regions:
		var region = regions[key]
		var mesh = region.navigation_mesh
		var vertices = mesh.vertices
		for i in mesh.get_polygon_count():
			var poly = mesh.get_polygon(i)
			var center = Vector3.ZERO
			for v in poly:
				center += vertices[v]
			center /= poly.size()
			if minf(center.x, 160 - center.x) < 3.6:
				samples.append([key, region.to_global(center)])
	var crossed = false
	for src in samples:
		for dst in samples:
			if src[0] == dst[0] or src[1].distance_squared_to(dst[1]) > 64:
				continue
			var path = NavigationServer3D.map_get_path(map, src[1], dst[1], true)
			if path.size() > 1 and path[-1].distance_to(dst[1]) < .25:
				crossed = true
				break
		if crossed:
			break
	var outside = Vector3(2500, 10, 2500)
	var path = People.route_to(map, samples[0][1], outside)
	var refused = path.is_empty() or path[-1].distance_to(outside) > 100.
	print("ROAM_NAV shared tile route=", crossed, " unreachable destination refused=", refused)
	quit(0 if crossed and refused else 1)
