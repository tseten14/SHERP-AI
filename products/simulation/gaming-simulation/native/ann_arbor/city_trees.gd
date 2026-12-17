extends RefCounted

# Offline crowns. Dimensions are local to the scanned 4.6 m source tree.
# Lowest live branch, crown radius, trunk radius, scaffolds and leaf budget.
const SHAPES = {
	"maple": [1.24, 1.49, .074, 17, 3980],
	"oak": [.90, 1.90, .103, 15, 4200],
	"elm": [1.38, 1.69, .084, 15, 3700],
	"locust": [1.39, 1.64, .069, 12, 2980],
	"linden": [1.09, 1.20, .073, 19, 3960],
	"plane": [1.14, 1.63, .091, 14, 3950],
	"upright": [1.05, .85, .068, 17, 3280],
	"flowering": [.77, 1.66, .086, 14, 3850],
	"spruce": [.30, .89, .065, 39, 4000],
	"pine": [1.67, 1.11, .063, 27, 3460],
	"willow": [.87, 1.73, .095, 16, 4000]
}
const HEIGHT = 4.6
const VARIANTS = 2
const NEAR = 44.
const MID = 110.
var rows = {}
var library = {}
var furniture
var billboards = {}


# Keep the original UVs, material and wind shader on each photographed blade.
class Surface:
	var points = PackedVector3Array()
	var normals = PackedVector3Array()
	var uv = PackedVector2Array()
	var indices = PackedInt32Array()
	var colors = PackedColorArray()
	var tangents = PackedFloat32Array()

	func finish(mesh, mat):
		var arrays = []
		arrays.resize(Mesh.ARRAY_MAX)
		arrays[Mesh.ARRAY_VERTEX] = points
		arrays[Mesh.ARRAY_NORMAL] = normals
		arrays[Mesh.ARRAY_TEX_UV] = uv
		arrays[Mesh.ARRAY_INDEX] = indices
		if not colors.is_empty():
			arrays[Mesh.ARRAY_COLOR] = colors
		if not tangents.is_empty():
			arrays[Mesh.ARRAY_TANGENT] = tangents
		mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
		mesh.surface_set_material(mesh.get_surface_count() - 1, mat)

	func limb(a, b, base_radius, top_radius, sides):
		var axis = a.direction_to(b)
		var u = axis.cross(Vector3.RIGHT if absf(axis.x) < .9 else Vector3.BACK).normalized()
		var v = axis.cross(u)
		var start = points.size()
		for i in sides + 1:
			var t = float(i) / sides
			var angle = TAU * t
			var n = u * cos(angle) + v * sin(angle)
			var tangent = axis.cross(n)
			points.append(a + n * base_radius)
			points.append(b + n * top_radius)
			uv.append(Vector2(t, 0))
			uv.append(Vector2(t, a.distance_to(b) / maxf(base_radius * TAU, .18)))
			for k in 2:
				normals.append(n)
				tangents.append_array(PackedFloat32Array([tangent.x, tangent.y, tangent.z, 1.]))
			if i < sides:
				var j = start + 2 * i
				indices.append_array(PackedInt32Array([j, j + 1, j + 3, j, j + 3, j + 2]))

	func blade(src, id, pose, shade):
		var start = points.size()
		var offset = id * 6
		var center = Vector3.ZERO
		var normal_basis = pose.basis.inverse().transposed()
		for i in 6:
			center += src[Mesh.ARRAY_VERTEX][offset + i]
		center /= 6.
		for i in 6:
			points.append(pose * (src[Mesh.ARRAY_VERTEX][offset + i] - center))
			normals.append((normal_basis * src[Mesh.ARRAY_NORMAL][offset + i]).normalized())
			uv.append(src[Mesh.ARRAY_TEX_UV][offset + i])
			colors.append(shade)
		for i in 12:
			indices.append(start + src[Mesh.ARRAY_INDEX][id * 12 + i] - offset)


func profile(form, t):
	# Fractional width along the crown and vertical reach of primary limbs.
	match form:
		"spruce":
			return Vector2(pow(1. - t, .8), -.15)
		"pine":
			return Vector2((1. - t) * .79 + .23, .17)
		"elm":
			return Vector2(.4 + .6 * sin(t * PI), 1.43)
		"oak":
			return Vector2(pow(sin(.51 + t * 2.6), .35), .52)
		"locust":
			return Vector2(.69 + .31 * sin(t * PI), .94)
		"linden":
			return Vector2(pow(1. - t, .4), .47)
		"upright":
			return Vector2(.53 + .47 * sin(t * PI), .97)
		"flowering":
			return Vector2(pow(sin(.52 + t * 2.48), .54), .72)
		"willow":
			return Vector2(.62 + .38 * sin(t * PI), .81)
		"plane":
			return Vector2(.52 + .43 * sin(t * PI), .9)
	return Vector2(sqrt(1. - pow(2. * t - 1., 2)), .6)


func architecture(form, spec, bark, medium, variant):
	var rng = RandomNumberGenerator.new()
	rng.seed = form.hash() + 3907 * variant
	var conifer = form in ["spruce", "pine"]
	var count = spec[3] - 2 * variant
	var previous = Vector3(0, -.1, 0)
	var radius = spec[2] * 1.6
	var phase = rng.randf() * TAU
	var sprays = []
	var lean = Vector3(rng.randf_range(-.08, .08), 0, rng.randf_range(-.08, .08))
	for i in count:
		var t = (i + .5) / count
		var y = lerpf(spec[0] + .16 * variant, 4.24, t)
		var direction = Vector3(cos(phase), 0, sin(phase))
		var girth = spec[2] * (.92 - .83 * t)
		var start = Vector3.UP * y + lean * y + direction * girth * .23
		if i == 0:
			bark.limb(previous, Vector3.UP * .13, radius, spec[2] * 1.18, 10)
			previous = Vector3.UP * .13
			radius = spec[2] * 1.21
		bark.limb(previous, start, radius, girth, 6 if medium else 10)
		previous = start
		radius = girth * 1.05
		var extent = profile(form, t)
		var reach = extent.x * spec[1] * rng.randf_range(.77, 1.13)
		if variant:
			reach *= 1. + .17 * sin(phase * 2. + 1.6)
		var tip = start + direction * reach
		tip.y = minf(4.32, start.y + extent.y * rng.randf_range(.6, 1.31))
		var cross_axis = direction.cross(Vector3.UP)
		var elbow = start.lerp(tip, .46) + cross_axis * reach * rng.randf_range(-.18, .18)
		elbow.y += (.03 if conifer else rng.randf_range(-.12, .18))
		var width = girth * (.31 if conifer else .66)
		var steps = 3 if medium else 6
		bark.limb(start, elbow, width, width * .63, steps)
		bark.limb(elbow, tip, width * .67, .005, steps)
		var forks = 3 if conifer else 6
		for j in forks:
			var f = (j + 1.) / forks
			var joint = elbow.lerp(tip, f)
			var end = joint + cross_axis * (.12 + .26 * reach) * (-1 if j % 2 else 1)
			end.y = minf(
				4.35,
				(
					joint.y + rng.randf_range(-.11, .10)
					if conifer
					else joint.y + rng.randf_range(-.26, .47)
				)
			)
			if form == "willow":
				end.y -= rng.randf_range(.55, 1.23)
			if not medium:
				bark.limb(joint, end, width * .29, .003, 3)
			sprays.append([joint, end])
		phase += 2.4 + rng.randf_range(-.37, .37)
	return sprays


func generate(form, source, medium, variant):
	var spec = SHAPES[form]
	var bark = Surface.new()
	var crown = Surface.new()
	var sprays = architecture(form, spec, bark, medium, variant)
	var rng = RandomNumberGenerator.new()
	rng.seed = form.hash() * 17 + variant
	var blades = source.surface_get_arrays(2)
	var count = blades[Mesh.ARRAY_VERTEX].size() / 6
	var conifer = form in ["spruce", "pine"]
	for i in int(spec[4] * (.25 if medium else 1.)):
		var spray = sprays[i % sprays.size()]
		var p = spray[0].lerp(spray[1], rng.randf())
		var offset = Vector3(rng.randfn(), rng.randfn(), rng.randfn()).limit_length(2.3)
		var spread = Vector3(.14, .07, .14) if conifer else Vector3(.19, .17, .19)
		if form == "willow":
			spread = Vector3(.12, .35, .12)
		p += offset * spread
		var scale = rng.randf_range(1.17, 1.78)
		var pose = Basis(Vector3.UP, rng.randf() * TAU)
		if conifer:
			pose = pose.scaled(Vector3(.82, .59, .82))
		if form == "willow":
			pose = pose.scaled(Vector3(.71, 1.27, .71))
		var light = rng.randf_range(.72, 1.15) * lerpf(.76, 1.12, p.y / HEIGHT)
		var shade = Color(light * rng.randf_range(.88, 1.15), light, light * .93, 1.)
		crown.blade(
			blades,
			rng.randi_range(0, count - 1),
			Transform3D(pose.scaled(Vector3.ONE * scale), p),
			shade
		)
	var mesh = ArrayMesh.new()
	bark.finish(mesh, source.surface_get_material(1))
	crown.finish(mesh, source.surface_get_material(2))
	return mesh


# Reuse both photographed far views. For each growth habit, reshape the
# same UVs in seven strips so an evergreen stays tapered beyond 110 metres.
func canopy(source, habit):
	var sheet = Surface.new()
	for i in 8:
		var t = float(i) / 7.
		var x = .5
		var y = t
		if habit == "cone":
			x *= lerpf(1.65, .15, t)
			y = pow(t, 1.44)
		elif habit == "vase":
			x *= lerpf(.45, 1.25, t)
			y = pow(t, .79)
		for side in 2:
			sheet.points.append(Vector3(x * (2 * side - 1), y - .5, 0))
			sheet.normals.append(Vector3.BACK)
			sheet.uv.append(Vector2(side, 1. - t))
		if i < 7:
			var j = i * 2
			sheet.indices.append_array(PackedInt32Array([j, j + 2, j + 3, j, j + 3, j + 1]))
	var mesh = ArrayMesh.new()
	sheet.finish(mesh, source.surface_get_material(0).duplicate())
	return mesh


func setup(root_dir, output, shared, canopies, register):
	var path = root_dir.path_join("city-build/city-trees.json")
	rows = JSON.parse_string(FileAccess.get_file_as_string(path))
	if not rows is Dictionary or rows.is_empty():
		return false
	furniture = shared
	if DirAccess.make_dir_recursive_absolute(output.path_join("trees")) != OK:
		return false
	for form in SHAPES:
		for kind in ["tree", "tree_mid"]:
			var source = shared.assets[kind][0].mesh
			if (
				source.get_surface_count() != 3
				or not source.surface_get_material(2) is ShaderMaterial
			):
				push_error("Expected the three-surface scanned tree with wind shader")
				return false
			for variant in VARIANTS:
				var model = "%s-%s-%d" % [kind, form, variant]
				var name = "trees/" + model + ".res"
				var mesh = generate(form, source, kind == "tree_mid", variant)
				if (
					ResourceSaver.save(mesh, output.path_join(name), ResourceSaver.FLAG_COMPRESS)
					!= OK
				):
					return false
				register.call(mesh, name)
				library[model] = mesh
	for habit in ["cone", "vase", "round"]:
		billboards[habit] = []
		for axis in 2:
			var view = canopy(canopies[axis], habit)
			var name = "trees/canopy-%s-%d.res" % [habit, axis]
			if ResourceSaver.save(view, output.path_join(name), ResourceSaver.FLAG_COMPRESS) != OK:
				return false
			register.call(view, name)
			billboards[habit].append(view)
	print("Packed ", library.size(), " tree models for ", rows.size(), " cells")
	return true


func batch(scene, mesh, transforms, colors, name, distance, begin):
	furniture.instances(scene, mesh, transforms, name, distance, begin)
	var multimesh = scene.get_child(-1).multimesh
	for i in colors.size():
		multimesh.set_instance_color(i, colors[i])


func apply(scene, key, near_view):
	for node in scene.find_children("*", "MultiMeshInstance3D", true, false):
		var label = str(node.name)
		if (
			label.begins_with("tree0")
			or label.begins_with("tree_mid")
			or label.begins_with("TreeCanopy")
		):
			node.free()
	var groups = {}
	var far = {}
	for tree in rows.get(key, []):
		var p = Vector3(tree[0], tree[1] - .04, tree[2])
		var form = tree[3]
		var spin = tree[4]
		var height = tree[5]
		var color = Color(tree[8], tree[9], tree[10], 1)
		var cell = "_%d_%d" % [floori(p.x / 64.), floori(-p.z / 64.)]
		if near_view:
			var model = "%s-%d" % [form, roundi(spin * 113.) % VARIANTS]
			var label = model + cell
			if not groups.has(label):
				groups[label] = [model, [], []]
			var scale = Vector3(tree[6], 1., tree[7]) * height / HEIGHT
			groups[label][1].append(
				Transform3D(Basis(Vector3.UP, spin) * Basis.from_scale(scale), p)
			)
			groups[label][2].append(color)
		var habit = "round"
		if form in ["spruce", "pine"]:
			habit = "cone"
		elif form in ["locust", "elm"]:
			habit = "vase"
		var tag = habit + cell if near_view else habit
		if not far.has(tag):
			far[tag] = [habit, [[], []], []]
		var width = height * (SHAPES[form][1] * 2. + .62) / HEIGHT
		for axis in 2:
			var size = Vector3(width * tree[6 + axis], height, 1.)
			var basis = Basis(Vector3.UP, spin + PI / 2. * axis) * Basis.from_scale(size)
			far[tag][1][axis].append(Transform3D(basis, p + Vector3.UP * height * .5))
		far[tag][2].append(color)
	for label in groups:
		var group = groups[label]
		batch(scene, library["tree-" + group[0]], group[1], group[2], "tree0_" + label, NEAR, 0.)
		batch(
			scene,
			library["tree_mid-" + group[0]],
			group[1],
			group[2],
			"tree_mid0_" + label,
			MID,
			NEAR
		)
	for label in far:
		var group = far[label]
		for axis in 2:
			batch(
				scene,
				billboards[group[0]][axis],
				group[1][axis],
				group[2],
				"TreeCanopy%d_%s" % [axis, label],
				0.,
				MID
			)
