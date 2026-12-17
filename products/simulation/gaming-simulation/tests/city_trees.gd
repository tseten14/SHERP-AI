extends SceneTree
# Read the actual pack after city assembly. No mesh generation or live rendering.
const Store = preload("res://world/store.gd")
const City = preload("res://ann_arbor/city_pack.gd")
const Trees = preload("res://ann_arbor/city_trees.gd")
var failures = []
var checks = 0
var fingerprints = {}
var sizes = {}


func check(ok, label):
	checks += 1
	if not ok and failures.size() < 15:
		failures.append(label)
	return ok


func inspect_model(name, budget):
	var mesh = load(City.PREFIX + "trees/" + name + ".res")
	if not check(mesh and mesh.get_surface_count() == 2, name + " surfaces"):
		return
	var trunk = mesh.surface_get_material(0)
	var leaves = mesh.surface_get_material(1)
	check(trunk is StandardMaterial3D and trunk.albedo_texture != null, name + " bark")
	check(
		(
			leaves is ShaderMaterial
			and leaves.shader.resource_path == "res://ann_arbor/leaves.gdshader"
			and leaves.get_shader_parameter("leaves") != null
		),
		name + " animated leaves"
	)
	var triangles = (mesh.surface_get_array_index_len(0) + mesh.surface_get_array_index_len(1)) / 3
	check(triangles < budget and triangles > budget * .45, name + " polygon budget")
	var wood = mesh.surface_get_arrays(0)
	var crown = mesh.surface_get_arrays(1)
	var fingerprint = hash(wood[Mesh.ARRAY_VERTEX])
	check(not fingerprints.has(fingerprint), name + " duplicate branch layout")
	fingerprints[fingerprint] = name
	check(crown[Mesh.ARRAY_COLOR].size() == crown[Mesh.ARRAY_VERTEX].size(), name + " colour")
	check(wood[Mesh.ARRAY_TANGENT].size() == wood[Mesh.ARRAY_VERTEX].size() * 4, name + " tangent")
	var bounds = mesh.get_aabb()
	check(bounds.position.y <= 0. and bounds.end.y > 4. and bounds.end.y < 6., name + " height")
	sizes[name] = bounds.size


func inspect_cell(key, count, far):
	var path = City.PREFIX + key + ("-far.scn" if far else ".scn")
	var packed = load(path)
	if not check(packed != null, "missing cell " + key):
		return
	var scene = packed.instantiate()
	var high = 0
	var medium = 0
	var cards = 0
	for node in scene.find_children("*", "MultiMeshInstance3D", true, false):
		var label = str(node.name)
		var batch = node.multimesh
		if label.begins_with("tree0_"):
			high += batch.instance_count
			check(node.visibility_range_end == Trees.NEAR, "near range")
		elif label.begins_with("tree_mid0_"):
			medium += batch.instance_count
			check(
				(
					node.visibility_range_begin == Trees.NEAR
					and node.visibility_range_end == Trees.MID
				),
				"mid range"
			)
		elif label.begins_with("TreeCanopy"):
			cards += batch.instance_count
			check(node.visibility_range_begin == Trees.MID, "far range")
		else:
			continue
		check(
			batch.use_colors and batch.mesh.resource_path.begins_with(City.PREFIX + "trees/"),
			"unshared or untinted mesh at " + key
		)
	check(high == (0 if far else count) and high == medium, key + " tree LOD count")
	check(cards == count * 2, key + " crossed far views")
	scene.free()


func _initialize():
	var root_dir = Store.root_path().path_join("ann-arbor")
	var catalog = JSON.parse_string(FileAccess.get_file_as_string(root_dir.path_join("world.json")))
	var rows = JSON.parse_string(
		FileAccess.get_file_as_string(root_dir.path_join("city-build/city-trees.json"))
	)
	if not rows or not City.mount(root_dir, catalog):
		quit(1)
		return
	for form in Trees.SHAPES:
		for i in Trees.VARIANTS:
			var suffix = "-%s-%d" % [form, i]
			inspect_model("tree" + suffix, 19000)
			inspect_model("tree_mid" + suffix, 5100)
	for habit in ["round", "vase", "cone"]:
		for axis in 2:
			var mesh = load(City.PREFIX + "trees/canopy-%s-%d.res" % [habit, axis])
			check(
				(
					mesh
					and mesh.surface_get_material(0)
					and mesh.surface_get_material(0).albedo_texture != null
				),
				"missing distant photograph"
			)
	if not failures.is_empty():
		printerr("CITY_TREES ", failures)
		quit(1)
		return
	check(sizes["tree-oak-0"].x > sizes["tree-spruce-0"].x * 1.35, "crown silhouettes")
	var keys = ["-3_1"]
	for key in rows:
		var tile = key.split("_")
		if absi(int(tile[0])) >= 15 and rows[key].size() > 8:
			keys.append(key)
			if keys.size() == 7:
				break
	check(keys.size() == 7, "outlying districts")
	for key in keys:
		check(rows.has(key), "placement records for " + key)
		for far in [false, true]:
			inspect_cell(key, rows.get(key, []).size(), far)
	print(
		"CITY_TREES ",
		checks,
		" checks, branch layouts=",
		fingerprints.size(),
		" cells=",
		keys,
		" failures=",
		failures
	)
	quit(0 if failures.is_empty() else 1)
