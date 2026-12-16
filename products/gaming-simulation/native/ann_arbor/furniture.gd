extends RefCounted
var cabinet: Mesh
var assets: Dictionary
var variation = FastNoiseLite.new()
var frontage_meshes = {}
var parked_shape = BoxShape3D.new()


func _init(cabinet_mesh, shared_assets):
	parked_shape.size = Vector3(1.70, 1.1, 4.16)
	cabinet = cabinet_mesh
	assets = shared_assets
	variation.seed = 251
	variation.frequency = .02
	var finishes = {
		"stonework": "#c5b9a3",
		"door": "#543e31",
		"porch": "#a49482",
		"trim": "#bdad98",
		"metal": "#484847",
		"awning0": "#335049",
		"awning1": "#723f37",
		"awning2": "#303f54"
	}
	for key in finishes:
		var box = BoxMesh.new()
		var mat = StandardMaterial3D.new()
		mat.albedo_color = Color(finishes[key])
		mat.vertex_color_use_as_albedo = true
		mat.roughness = .77
		box.material = mat
		frontage_meshes[key] = box

	var shaft = CylinderMesh.new()
	shaft.top_radius = .43
	shaft.bottom_radius = .5
	shaft.height = 1.
	shaft.radial_segments = 32
	shaft.rings = 1
	shaft.material = frontage_meshes.stonework.material
	var arrays = shaft.get_mesh_arrays()
	var vertices = arrays[Mesh.ARRAY_VERTEX]
	var normals = arrays[Mesh.ARRAY_NORMAL]
	# Slightly inset alternating ribs on the vertical surface.
	for i in vertices.size():
		if absf(normals[i].y) > .9:
			continue
		var angle = atan2(vertices[i].z, vertices[i].x)
		var rib = .96 + .04 * cos(angle * 16.)
		vertices[i].x *= rib
		vertices[i].z *= rib
	arrays[Mesh.ARRAY_VERTEX] = vertices
	var fluted = ArrayMesh.new()
	fluted.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	fluted.surface_set_material(0, shaft.material)
	frontage_meshes.fluted = fluted
	var moulding = CylinderMesh.new()
	moulding.top_radius = .5
	moulding.bottom_radius = .45
	moulding.height = 1.
	moulding.radial_segments = 32
	moulding.rings = 1
	moulding.material = shaft.material
	frontage_meshes.moulding = moulding


func instances(root, mesh, transforms, label, distance = 0.0, begin = 0.0):
	if transforms.is_empty():
		return
	var node = MultiMeshInstance3D.new()
	node.name = label
	node.visibility_range_end = distance
	node.visibility_range_begin = begin
	node.multimesh = MultiMesh.new()
	node.multimesh.transform_format = MultiMesh.TRANSFORM_3D
	node.multimesh.use_colors = true
	node.multimesh.mesh = mesh
	node.multimesh.instance_count = transforms.size()
	for i in transforms.size():
		node.multimesh.set_instance_transform(i, transforms[i])
		var pos = transforms[i].origin
		var amount = .95 + .05 * variation.get_noise_2d(pos.x, pos.z)
		var tint = Color(amount, amount, amount, 1)
		if label.begins_with("tree") or label.begins_with("TreeCanopy"):
			var hue = .5 + .5 * variation.get_noise_2d(pos.x * 5., pos.z * 5.)
			tint = Color(.54, .78, .70).lerp(Color(1.24, 1.07, .57), hue)
		node.multimesh.set_instance_color(i, tint)
	root.add_child(node)
	node.owner = root


func add_frontages(root, entries):
	var by_finish = {}
	for p in entries:
		var key = p[0]
		if not by_finish.has(key):
			by_finish[key] = []
		var frame = Basis(Vector3.UP, p[4]) * Basis.from_scale(Vector3(p[5], p[6], p[7]))
		by_finish[key].append(Transform3D(frame, Vector3(p[1], p[2], p[3])))
	for key in by_finish:
		instances(root, frontage_meshes[key], by_finish[key], key, 100.)


func apply(root, entries):
	var cabinets = []
	var placements = {}
	for entry in entries:
		var p = entry.position
		var pos = Vector3(p[0], p[1], p[2])
		var t = Transform3D(Basis(Vector3.UP, entry.yaw), pos)
		if entry.kind in ["sedan", "hatchback"]:
			var body = StaticBody3D.new()
			body.collision_layer = 4
			body.collision_mask = 2
			body.transform = t.translated_local(Vector3(0, .72, 0))
			root.add_child(body)
			body.owner = root
			var col = CollisionShape3D.new()
			col.shape = parked_shape
			body.add_child(col)
			col.owner = root
		if entry.kind == "cabinet":
			cabinets.append(t)
			var body = StaticBody3D.new()
			root.add_child(body)
			body.owner = root
			body.transform = t.translated(Vector3.UP * .7)
			var collider = CollisionShape3D.new()
			collider.shape = BoxShape3D.new()
			collider.shape.size = Vector3(.82, 1.4, .51)
			body.add_child(collider)
			collider.owner = root
		else:
			if not placements.has(entry.kind):
				placements[entry.kind] = []
			placements[entry.kind].append(t)
	instances(root, cabinet, cabinets, "SignalCabinets")
	for kind in placements:
		add_asset(root, kind, placements[kind], 110.)


func add_asset(root, kind, placements, distance, begin = 0., suffix = ""):
	for i in assets[kind].size():
		var part = assets[kind][i]
		var transforms = []
		for placement in placements:
			transforms.append(placement * part.transform)
		instances(root, part.mesh, transforms, kind + str(i) + suffix, distance, begin)


func add_signs(root, signs):
	var boards = []
	for sign_entry in signs:
		var p = sign_entry.position
		var frame = Transform3D(Basis(Vector3.UP, sign_entry.yaw), Vector3(p[0], p[1], p[2]))
		boards.append(frame.scaled_local(Vector3(sign_entry.width, .48, .10)))
		var label = Label3D.new()
		label.text = sign_entry.text
		label.font_size = 48
		label.outline_size = 0
		label.modulate = Color("#f3e4c4")
		var text_width = (
			ThemeDB.fallback_font.get_string_size(label.text, HORIZONTAL_ALIGNMENT_LEFT, -1, 48).x
		)
		label.pixel_size = minf(.0066, (sign_entry.width - .17) / maxf(1., text_width))
		label.double_sided = false
		label.visibility_range_end = 65.
		root.add_child(label)
		label.owner = root
		label.transform = frame.translated_local(Vector3(0, 0, .058))
	instances(root, frontage_meshes["awning0"], boards, "ShopSignBoards", 75.)


func replace_canopies(scene, trees, near_view):
	var groups = {}
	for t in trees:
		var key = Vector2i(floori(t[0] / 32.), floori(t[2] / 32.))
		if not groups.has(key):
			groups[key] = []
		groups[key].append(t)
	if near_view:
		for key in groups:
			var placements = []
			for tree in groups[key]:
				var scale_factor = (4.0 + 1.55 * tree[3]) / 4.76
				var stretch = variation.get_noise_2d(tree[0] * 2., tree[2] * 2.) * .23
				var basis = Basis(Vector3.UP, tree[4]).scaled(
					Vector3(1. + stretch, 1., 1. - stretch) * scale_factor
				)
				placements.append(Transform3D(basis, Vector3(tree[0], tree[1], tree[2])))
			var suffix = "_%d_%d" % [key.x, key.y]
			add_asset(scene, "tree", placements, 44., 0., suffix)
			add_asset(scene, "tree_mid", placements, 110., 44., suffix)
	for node in scene.find_children("*", "MeshInstance3D", true, false):
		if node.mesh.get_surface_count() != 1:
			continue
		var mat = node.mesh.surface_get_material(0)
		if mat == null or not mat.resource_name.begins_with("Tree Small 02 "):
			continue
		if near_view:
			node.free()
			continue
		var axis = int(mat.resource_name.right(1))
		var quad = QuadMesh.new()
		quad.material = mat.duplicate()
		quad.material.vertex_color_use_as_albedo = true
		for key in groups:
			var transforms = []
			for t in groups[key]:
				var size = 4.0 + 1.55 * t[3]
				var basis = (
					Basis(Vector3.UP, t[4] + axis * PI / 2)
					* Basis.from_scale(Vector3(size, size, 1))
				)
				transforms.append(Transform3D(basis, Vector3(t[0], t[1] + size * .5, t[2])))
			instances(
				scene, quad, transforms, "TreeCanopy%d_%d_%d" % [axis, key.x, key.y], 0., 110.
			)
		node.free()
