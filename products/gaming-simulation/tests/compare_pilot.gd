extends SceneTree

# The 51 interior cells use prebuilt scenes, without raw city-build mesh files.
# Mount one pack per process so identical res:// paths cannot alias cached assets.
const City = preload("res://ann_arbor/city_pack.gd")
const SURFACES = [
	"ground",
	"asphalt",
	"path",
	"apron",
	"crosswalk",
	"tree_well",
	"parking",
	"paint",
	"lane_dash",
	"water",
	"lawn",
	"curb",
	"approach"
]


func _initialize():
	call_deferred("compare")


func local_pose(node):
	# Packed scenes are inspected off-tree. Include every parent transform.
	var pose = Transform3D.IDENTITY
	while node:
		if node is Node3D:
			pose = node.transform * pose
		node = node.get_parent()
	return pose


func fingerprint(scene, far):
	var digest = HashingContext.new()
	digest.start(HashingContext.HASH_SHA256)
	var counts = {}
	for node in scene.find_children("*", "MeshInstance3D", true, false):
		var label = str(node.name)
		if not label in SURFACES:
			continue
		var vertices = node.mesh.get_faces()
		if vertices.is_empty() or vertices.size() % 3 != 0:
			return {}
		counts[label] = counts.get(label, 0) + int(vertices.size() / 3)
		digest.update(var_to_bytes([label, local_pose(node), vertices]))
	if not counts.has("ground"):
		return {}
	var colliders = scene.find_children("*", "CollisionShape3D", true, false)
	if far != colliders.is_empty():
		return {}
	for node in colliders:
		var shape = node.shape
		var body = node.get_parent()
		var state = [local_pose(node), node.disabled, body.collision_layer, body.collision_mask]
		if shape is ConcavePolygonShape3D:
			state.append_array([shape.backface_collision, shape.get_faces()])
		elif shape is BoxShape3D:
			state.append(shape.size)
		else:
			return {}
		digest.update(var_to_bytes(state))
	return {
		"hash": digest.finish().hex_encode(), "colliders": colliders.size(), "triangles": counts
	}


func compare():
	var path = OS.get_cmdline_user_args()[0]
	var world = JSON.parse_string(FileAccess.get_file_as_string(path.path_join("world.json")))
	var cells = JSON.parse_string(
		FileAccess.get_file_as_string(path.path_join("city-build/cells.json"))
	)
	if not world or not cells or not City.mount(path, world):
		quit(1)
		return
	var output = {}
	for cell in cells:
		if not cell[3]:
			continue
		for suffix in [".scn", "-far.scn"]:
			var name = cell[0] + suffix
			var resource = load(City.PREFIX + name)
			if not resource:
				quit(1)
				return
			var scene = resource.instantiate()
			var result = fingerprint(scene, suffix == "-far.scn")
			scene.free()
			if result.is_empty():
				push_error("Invalid pilot scene " + name)
				quit(1)
				return
			output[name] = result
	print("PILOT_GEOMETRY ", JSON.stringify(output))
	quit()
