extends "res://ann_arbor/pack.gd"

var build = root_dir.path_join("city-build")
var materials = {}
var canopies = {}
var cabinet: Mesh
var furniture
var tree_baker = preload("res://ann_arbor/city_trees.gd").new()
var walls = preload("res://ann_arbor/city_walls.gd").new()
var landmarks = preload("res://ann_arbor/city_landmarks.gd").new(root_dir)
var tower = preload("res://ann_arbor/bank_shell.gd").new(build)
var masts = preload("res://ann_arbor/signal_masts.gd").new()


func _initialize():
	call_deferred("make_city")


func read_json(path):
	return JSON.parse_string(FileAccess.get_file_as_string(path))


func templates(pilot, catalog):
	if not CityPack.mount(pilot, catalog):
		return false
	for key in read_json(output.path_join("textures.json")):
		var name = "textures/" + key + ".res"
		files[name] = output.path_join(name)
	var assets = {}
	for name in DirAccess.get_files_at(output.path_join("street-art")):
		if not name.ends_with(".res"):
			continue
		var path = "street-art/" + name
		files[path] = output.path_join(path)
		var kind = name.get_slice("-", 0)
		if not kind in assets:
			assets[kind] = []
		assets[kind].append(
			{"mesh": load(CityPack.PREFIX + path), "transform": Transform3D.IDENTITY}
		)
	for key in catalog.chunks:
		var source = load(CityPack.PREFIX + key + ".scn").instantiate()
		for mesh in source.find_children("*", "MeshInstance3D", true, false):
			var label = str(mesh.name)
			if not label in materials:
				materials[label] = mesh.mesh.surface_get_material(0).duplicate()
		for node in source.find_children("*", "MultiMeshInstance3D", true, false):
			if str(node.name).begins_with("TreeCanopy"):
				canopies[int(str(node.name)[10])] = node.multimesh.mesh
			if node.name == "SignalCabinets":
				cabinet = node.multimesh.mesh
		source.free()
	print("City palette ", materials.keys(), " canopies ", canopies.keys(), " cabinet ", cabinet)
	furniture = preload("res://ann_arbor/furniture.gd").new(cabinet, assets)
	return true


func save_cell(scene, filename):
	var packed = PackedScene.new()
	return (
		packed.pack(scene) == OK
		and (
			ResourceSaver.save(packed, output.path_join(filename), ResourceSaver.FLAG_COMPRESS)
			== OK
		)
	)


func add_mesh(scene, label, stream, material):
	var count = stream.get_32()
	if count <= 0 or count % 3 != 0:
		return false
	var arrays = []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = stream.get_buffer(12 * count).to_vector3_array()
	arrays[Mesh.ARRAY_NORMAL] = stream.get_buffer(12 * count).to_vector3_array()
	arrays[Mesh.ARRAY_TEX_UV] = stream.get_buffer(8 * count).to_vector2_array()
	if label in ["elevation", "slate"]:
		arrays[Mesh.ARRAY_TEX_UV2] = stream.get_buffer(8 * count).to_vector2_array()
	if label == "asphalt":
		var tangent = PackedFloat32Array()
		tangent.resize(count * 4)
		for i in count:
			tangent[i * 4] = 1.
			tangent[i * 4 + 3] = 1.
		arrays[Mesh.ARRAY_TANGENT] = tangent
	var node = MeshInstance3D.new()
	node.name = label
	node.mesh = ArrayMesh.new()
	node.mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	node.mesh.surface_set_material(0, material)
	if (
		label
		in ["paint", "lane_dash", "crosswalk", "water", "ground", "asphalt", "path", "parking"]
	):
		node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	scene.add_child(node)
	node.owner = scene
	return true


func save_pilot(key):
	for suffix in ["-far.scn", ".scn"]:
		var scene = load(CityPack.PREFIX + key + suffix).instantiate()
		if not tower.apply(scene, key, walls.finish) or not walls.reface(scene, key):
			return false
		var near_view = suffix == ".scn"
		tree_baker.apply(scene, key, near_view)
		if near_view and not landmarks.apply(scene, key):
			return false
		if not save_cell(scene, key + suffix):
			return false
		scene.free()
	return true


func save_landscape(key, record):
	var scene = Node3D.new()
	scene.name = "AnnArbor"
	var base = build.path_join(key)
	var photo = Image.load_from_file(base + ".jpg")
	var texture = packed_texture(ImageTexture.create_from_image(photo))
	if not texture:
		return false
	var palette = materials.duplicate()
	palette.ground = materials.ground.duplicate()
	palette.ground.set_shader_parameter("finish", texture)
	palette.roof = materials.roof.duplicate()
	palette.roof.albedo_texture = texture
	if record.road > 0:
		var mask = Image.load_from_file(base + ".png")
		var wear = packed_texture(ImageTexture.create_from_image(mask), "linear")
		if not wear:
			return false
		palette.asphalt = materials.asphalt.duplicate()
		palette.asphalt.set_shader_parameter("distress", wear)
	var stream = FileAccess.open(base + ".bin", FileAccess.READ)
	if not stream:
		return false
	while stream.get_position() < stream.get_length():
		var label = stream.get_buffer(stream.get_32()).get_string_from_utf8()
		if not palette.has(label) or not add_mesh(scene, label, stream, palette[label]):
			push_error("Missing surface " + label)
			return false
	stream.close()
	tree_baker.apply(scene, key, false)
	# Distant cells have the same silhouettes, but omit physics, props and full tree meshes.
	if not save_cell(scene, key + "-far.scn"):
		return false
	for node in scene.find_children("*", "MeshInstance3D", true, false):
		if (
			node.name not in ["paint", "lane_dash", "crosswalk", "water"]
			and not attach_collision(node, scene)
		):
			return false
	tree_baker.apply(scene, key, true)
	if not landmarks.apply(scene, key):
		return false
	if not record.trim.is_empty():
		landmarks.add_batches(scene, {"fascia": record.trim})
	masts.apply(scene, record.props, furniture)
	furniture.apply(scene, record.props)
	var lights = PackedVector3Array()
	for prop in record.props:
		if prop.kind == "street_lamp":
			var p = prop.position
			lights.append(Vector3(p[0], p[1] + 5.76, p[2]))
	scene.set_meta("fixture_positions", lights)
	var ok = save_cell(scene, key + ".scn")
	scene.free()
	baked_textures.clear()
	return ok


func make_city():
	var pilot = OS.get_cmdline_user_args()[0]
	var catalog = read_json(pilot.path_join("world.json"))
	if not templates(pilot, catalog) or canopies.size() != 2 or not cabinet:
		quit(1)
		return
	if (
		not tree_baker.setup(root_dir, output, furniture, canopies, register_resource)
		or not walls.setup(build, materials.red.get_shader_parameter("rooms"), packed_texture)
	):
		push_error("Missing city tree or wall assets")
		quit(1)
		return
	materials.elevation = walls.finish
	materials.slate = walls.finish
	var river = ShaderMaterial.new()
	river.shader = preload("res://ann_arbor/river.gdshader")
	materials.water = river
	var mapped = read_json(pilot.path_join("furniture.json"))
	var street_props = {}
	var cells = read_json(build.path_join("cells.json"))
	catalog.chunks = {}
	var index = 0
	for cell in cells:
		var key = cell[0]
		catalog.chunks[key] = {"origin": [cell[1], cell[2]]}
		if cell[3]:
			if not save_pilot(key):
				push_error("Failed to prepare downtown " + key)
				quit(1)
				return
			street_props[key] = mapped.get(key, [])
			continue
		var record = read_json(build.path_join(key + ".json"))
		var controls = []
		for item in record.props:
			if item.get("mast", false) or item.kind == "street_lamp":
				item.mast = item.get("mast", false)
				controls.append(item)
		if not controls.is_empty():
			street_props[key] = controls
		if not save_landscape(key, record):
			push_error("Cannot prepare " + key)
			quit(1)
			return
		index += 1
		if index % 12 == 0:
			await process_frame
		if index % 240 == 0:
			print("Created ", index, " landscapes in ", Time.get_ticks_msec(), " ms")
	var file = FileAccess.open(root_dir.path_join("furniture.json"), FileAccess.WRITE)
	file.store_string(JSON.stringify(street_props))
	file.close()
	print("Pilot wall triangles mapped ", walls.matched, " fallback ", walls.fallback)
	if walls.matched == 0 or not publish(catalog):
		push_error("Failed publishing city pack")
		quit(1)
		return
	print("Packed ", cells.size(), " cells as ", catalog.cityPack)
	quit()
