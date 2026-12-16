extends SceneTree

# Use the local downloaded profile with the optional front baked first.
const Store = preload("res://world/store.gd")
const Front = preload("res://free_roam/munger_front.gd")


class Stage:
	extends Node3D
	var data_dir = Store.root_path().path_join("ann-arbor")
	var manifest = JSON.parse_string(
		FileAccess.get_file_as_string(data_dir.path_join("world.json"))
	)
	var resident = {}


func _initialize():
	call_deferred("check")


func require(ok, message):
	if not ok:
		push_error(message)
		quit(1)
	return ok


func check():
	var game = Stage.new()
	root.add_child(game)
	var pack = game.data_dir.path_join("native").path_join(game.manifest.cityPack)
	if not require(ProjectSettings.load_resource_pack(pack, false), "Cannot mount local city"):
		return

	var original = game.manifest.cityPack
	game.manifest.cityPack = "unknown.pck"
	var disabled = Front.new()
	game.add_child(disabled)
	disabled.setup(game)
	game.manifest.cityPack = original
	if not require(not is_instance_valid(disabled.block), "Unexpected patch on another city"):
		return
	disabled.free()

	var front = Front.new()
	game.add_child(front)
	front.setup(game)
	if not require(is_instance_valid(front.block) and not front.visible, "Bake Munger first"):
		return
	for node in front.block.get_children():
		if not require(
			(node is MeshInstance3D or node is MultiMeshInstance3D) and node.get_child_count() == 0,
			"Expected visual mesh only"
		):
			return
	if not require(has_visuals(front.block), "Missing Munger geometry or local texture"):
		return
	check_stream(game, front)


func has_trees(block):
	var trees = block.get_node_or_null("ThompsonLindens")
	if not trees is MultiMeshInstance3D or trees.multimesh.instance_count != 8:
		return false
	if trees.get_meta("placements").size() != 8 or trees.get_meta("tints").size() != 8:
		return false
	for placement in trees.get_meta("placements"):
		if not AABB(Vector3(-44, 22, 322), Vector3(4, 4, 80)).has_point(placement.origin):
			return false
	return trees.multimesh.mesh and trees.multimesh.mesh.get_surface_count() == 2


func has_visuals(block):
	if not has_trees(block):
		return false
	for tag in ["Thompson", "West", "South", "North", "Roof", "Entrance", "Forecourt"]:
		var part = block.get_node_or_null(tag)
		if not part or part.mesh.surface_get_array_index_len(0) < 3:
			return false
		var material = part.get_active_material(0)
		if not material is ShaderMaterial or not material.shader:
			return false
		for key in ["brick", "ashlar", "rooms"]:
			if not material.get_shader_parameter(key) is Texture2D:
				return false
	return true


func check_stream(game, front):
	var previous
	for suffix in ["-far", "", "-far", ""]:
		var scene = load(Front.CELL + suffix + ".scn")
		var chunk = scene.instantiate()
		chunk.position = Vector3(-160, 0, 480)
		var physical = chunk.find_children("*", "CollisionObject3D", true, false)
		var materials = {}
		for path in [
			"Elevation_red", "roof", "DistantGeometry/Elevation_red", "DistantGeometry/roof"
		]:
			if chunk.has_node(path):
				materials[path] = chunk.get_node(path).get_active_material(0)
		game.add_child(chunk)
		if previous:
			previous.free()
		if not require(front.visible and front.active == chunk, "Patch lost on LOD transition"):
			return
		if not require(
			physical == chunk.find_children("*", "CollisionObject3D", true, false),
			"Collision tree differs"
		):
			return
		for path in materials:
			var target = chunk.get_node(path)
			var expected = 60 if path.ends_with("roof") else 48
			if not require(
				target.mesh.surface_get_array_index_len(0) == expected,
				"Unexpected indices for " + path
			):
				return
			if not require(
				materials[path] == target.get_active_material(0), "Changed neighbour material"
			):
				return
		var unpatched = scene.instantiate()
		if not require(
			unpatched.get_node("roof").mesh.surface_get_array_index_len(0) == 93,
			"Mutated shared roof"
		):
			return
		unpatched.free()
		previous = chunk
	previous.free()
	if not require(not front.visible and front.active == null, "Munger visible after unload"):
		return
	game.free()
	print("MUNGER_BLOCK_OK")
	quit()
