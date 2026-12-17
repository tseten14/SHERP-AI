extends RefCounted
# Bake only. All relief uses cell-local coordinates and shares the original collision hull.

var cells: Dictionary = {}
var meshes: Dictionary = {}


func _init(directory: String):
	var path = directory.path_join("city-build/landmarks.json")
	if not FileAccess.file_exists(path):
		push_error("Bake city_landmarks.py before packing the downtown scenes")
		return
	var plan = JSON.parse_string(FileAccess.get_file_as_string(path))
	if plan is Dictionary and plan.has("cells"):
		cells = plan.cells


func bell_mesh() -> ArrayMesh:
	# Turn a flared brass bell with a thick lip and an open, shaded underside.
	var profile = [
		Vector2(.04, .51),
		Vector2(.13, .49),
		Vector2(.17, .40),
		Vector2(.25, .35),
		Vector2(.29, .25),
		Vector2(.31, .02),
		Vector2(.34, -.14),
		Vector2(.42, -.29),
		Vector2(.50, -.36),
		Vector2(.52, -.40),
		Vector2(.52, -.44),
		Vector2(.46, -.44),
		Vector2(.28, -.17),
		Vector2(.04, -.10)
	]
	var tool = SurfaceTool.new()
	tool.begin(Mesh.PRIMITIVE_TRIANGLES)
	for i in range(profile.size() - 1):
		var v: Vector2 = profile[i + 1] - profile[i]
		var normal = Vector2(-v.y, v.x).normalized()
		for j in 32:
			for corner in [0, 1, 2, 1, 3, 2]:
				var angle = TAU * (j + corner % 2) / 32.
				var radial = Vector3(cos(angle), 0, sin(angle))
				var p: Vector2 = profile[i + (corner >> 1)]
				tool.set_normal(radial * normal.x + Vector3.UP * normal.y)
				tool.add_vertex(radial * p.x + Vector3.UP * p.y)
	tool.index()
	return tool.commit()


func primitive(kind: String) -> Mesh:
	if meshes.has(kind):
		return meshes[kind]
	var mat = StandardMaterial3D.new()
	mat.vertex_color_use_as_albedo = true
	mat.vertex_color_is_srgb = true
	mat.roughness = .75
	if kind == "glass":
		mat.roughness = .12
		mat.metallic = .36
	if kind in ["metal", "bell", "clock"]:
		mat.roughness = .29
		mat.metallic = .45 if kind != "bell" else .74
	var mesh: Mesh
	if kind == "bell":
		mesh = bell_mesh()
		mat.cull_mode = BaseMaterial3D.CULL_DISABLED
	elif kind == "clock":
		var cylinder = CylinderMesh.new()
		cylinder.height = 1.
		cylinder.radial_segments = 36
		mesh = cylinder
	elif kind == "lamp":
		var bulb = SphereMesh.new()
		bulb.radial_segments = 8
		bulb.rings = 4
		mat.emission_enabled = true
		mat.emission = Color("#ffe5a5")
		mat.emission_energy_multiplier = 1.7
		mesh = bulb
	else:
		mesh = BoxMesh.new()
	mesh.surface_set_material(0, mat)
	meshes[kind] = mesh
	return mesh


func lettering(scene: Node3D, frame: Transform3D, p: Array, kind: String):
	var dark = kind == "letters"
	var label = Label3D.new()
	label.name = "MarqueeLettering"
	label.text = p[8]
	label.font_size = 96
	label.outline_size = 0
	label.modulate = Color("#822524" if dark else "#fff0cc")
	if kind == "gilt":
		var font = FontVariation.new()
		font.base_font = ThemeDB.fallback_font
		font.variation_transform = Transform2D(Vector2(1., 0.), Vector2(-.27, 1.), Vector2.ZERO)
		font.variation_embolden = .42
		label.font = font
		label.modulate = Color("#e9b56e")
		label.outline_size = 4
		label.outline_modulate = Color("#583f2e")
	label.shaded = dark
	var size = ThemeDB.fallback_font.get_string_size(p[8], HORIZONTAL_ALIGNMENT_LEFT, -1, 96)
	label.pixel_size = minf(p[5] / size.x, p[6] / size.y)
	label.transform = frame
	label.visibility_range_end = 90.
	scene.add_child(label, true)
	label.owner = scene


func apply(scene: Node3D, key: String) -> bool:
	if cells.is_empty():
		return false
	if not cells.has(key):
		return true
	add_batches(scene, cells[key])
	return true


func add_batches(scene: Node3D, groups: Dictionary):
	for kind in groups:
		var entries = groups[kind]
		var is_text = kind in ["letters", "text", "gilt"]
		var batch = MultiMesh.new()
		if not is_text:
			batch.transform_format = MultiMesh.TRANSFORM_3D
			batch.use_colors = true
			batch.mesh = primitive(kind)
			batch.instance_count = entries.size()
		for i in entries.size():
			var p = entries[i]
			var position = Vector3(p[0], p[1], p[2])
			var basis = Basis(Vector3.UP, p[3]) * Basis(Vector3.BACK, p[4])
			if is_text:
				lettering(scene, Transform3D(basis, position), p, kind)
				continue
			basis *= Basis.from_scale(Vector3(p[5], p[6], p[7]))
			if kind == "clock":
				basis *= Basis(Vector3.RIGHT, PI / 2.)
			batch.set_instance_transform(i, Transform3D(basis, position))
			batch.set_instance_color(i, Color(p[8]))
		if not is_text:
			var node = MultiMeshInstance3D.new()
			node.name = "Landmark_" + kind
			node.multimesh = batch
			node.visibility_range_end = 155. if kind == "stone" else 112.
			node.visibility_range_end_margin = 9.
			if kind == "lamp" or kind == "glass":
				node.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
			scene.add_child(node, true)
			node.owner = scene
