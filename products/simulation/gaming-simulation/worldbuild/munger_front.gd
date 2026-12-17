extends SceneTree

# Bake only the new building, plus two tiny index-buffer replacements for the
# surrounding city meshes. Never modify the mounted city or a physics resource.
enum { BRICK, STONE, GLASS, ZINC, OAK, LAMP, SPANDREL, FLUTED, PORTAL, IRON, BRASS, LOAM, GRASS }
const Store = preload("res://world/store.gd")
const Patch = preload("res://free_roam/munger_front.gd")
const Finish = preload("res://free_roam/munger_finish.gdshader")
const FRONT = Vector3(-45.605, 24.26, 361.828)
const EAST = Vector3(.999894, 0, .014554)
const NORTH = Vector3(.014554, 0, -.999894)
const RUN = 80.74
const WIDTH = 49.02
const BAY = RUN / 21.
const EAVES = 20.07
# Section dimensions of the old city mesh. Spread the LiDAR correction
# uniformly above the second-floor cornice, keeping entrances at grade.
const RIDGE = 23.54
const CORNICE = 7.298
const DECK = 24.98
const STRETCH = (DECK - CORNICE) / (RIDGE - CORNICE)
var fitting_elevations = true

var wall: Transform3D
var vertices = PackedVector3Array()
var normals = PackedVector3Array()
var tex = PackedVector2Array()
var codes = PackedVector2Array()
var indices = PackedInt32Array()
var dressing: ShaderMaterial
var model = Node3D.new()
var panes = 0


func _initialize():
	var base = Store.root_path()
	var city = base.path_join("ann-arbor")
	var info = JSON.parse_string(FileAccess.get_file_as_string(city.path_join("world.json")))
	if not info is Dictionary or info.get("cityPack") != Patch.PACK:
		push_error("Munger requires the matching Ann Arbor city pack.")
		quit(1)
		return
	if not ProjectSettings.load_resource_pack(
		city.path_join("native").path_join(Patch.PACK), false
	):
		quit(1)
		return
	var source = load(Patch.CELL + ".scn").instantiate()
	model.name = "Munger"
	model.set_meta("city_pack", Patch.PACK)
	for surface in Patch.SURFACES:
		var edited = without_munger(
			source.get_node(surface).mesh, 24 if surface == "Elevation_red" else 11
		)
		if not edited:
			push_error("Munger footprint mismatch in " + surface)
			quit(1)
			return
		model.set_meta(surface, edited)
	dressing = ShaderMaterial.new()
	dressing.shader = Finish
	for name in ["brick", "ashlar", "rooms"]:
		var texture = source.get_node("Elevation_red").get_active_material(0).get_shader_parameter(
			name
		)
		dressing.set_shader_parameter(name, texture)
	source.free()
	# Local design coordinates are screen right, up and outward per elevation.
	for front in [true, false]:
		var sign_x = 1. if front else -1.
		wall = Transform3D(
			Basis(NORTH * sign_x, Vector3.UP, EAST * sign_x),
			FRONT if front else FRONT - EAST * WIDTH
		)
		elevation(front)
		emit_mesh("Thompson" if front else "West")
	for south in [true, false]:
		var direction = 1. if south else -1.
		wall = Transform3D(
			Basis(EAST * direction, Vector3.UP, -NORTH * direction),
			FRONT - EAST * WIDTH * .5 - NORTH * (RUN * .5 * direction)
		)
		end_wall(south)
		emit_mesh("South" if south else "North")
	wall = Transform3D(Basis(NORTH, Vector3.UP, EAST), FRONT)
	fitting_elevations = false
	roof()
	emit_mesh("Roof")
	portal()
	inscription()
	emit_mesh("Entrance")
	forecourt()
	emit_mesh("Forecourt")
	var packed = PackedScene.new()
	var path = base.path_join(Patch.FILE)
	var status = DirAccess.make_dir_recursive_absolute(path.get_base_dir())
	if status == OK:
		status = packed.pack(model)
	if status == OK:
		status = ResourceSaver.save(packed, path, ResourceSaver.FLAG_COMPRESS)
	model.free()
	if status != OK:
		push_error("Could not write private Munger scene: " + error_string(status))
	quit(status)


func without_munger(mesh: ArrayMesh, expected: int) -> ArrayMesh:
	var arrays = mesh.surface_get_arrays(0)
	var points = arrays[Mesh.ARRAY_VERTEX]
	var old = arrays[Mesh.ARRAY_INDEX]
	var keep = PackedInt32Array()
	var count = old.size() if old else points.size()
	for i in range(0, count, 3):
		var hits = 0
		for j in 3:
			var p = points[old[i + j] if old else i + j] + Vector3(-160, 0, 480)
			if (
				p.x >= -95.23
				and p.x <= -45.
				and p.z >= 320.73
				and p.z < 406.24
				and absf(p.y - 47.8014) < .01
			):
				hits += 1
		if hits == 0:
			for j in 3:
				keep.append(old[i + j] if old else i + j)
	if count - keep.size() != 3 * expected:
		return null
	arrays[Mesh.ARRAY_INDEX] = keep
	var edited = ArrayMesh.new()
	edited.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
	return edited


func emit_mesh(label: String):
	var data = []
	data.resize(Mesh.ARRAY_MAX)
	data[Mesh.ARRAY_VERTEX] = vertices
	data[Mesh.ARRAY_NORMAL] = normals
	data[Mesh.ARRAY_TEX_UV] = tex
	data[Mesh.ARRAY_TEX_UV2] = codes
	data[Mesh.ARRAY_INDEX] = indices
	var part = MeshInstance3D.new()
	part.name = label
	part.mesh = ArrayMesh.new()
	part.mesh.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, data)
	part.mesh.surface_set_material(0, dressing)
	model.add_child(part)
	part.owner = model
	print(label, " triangles ", indices.size() / 3)
	vertices.clear()
	normals.clear()
	tex.clear()
	codes.clear()
	indices.clear()


func roof():
	# USGS first returns across the roof rise from a low perimeter deck to
	# a setback roof and a narrower, raised centre. Close all four sides.
	box(0, DECK - .09, -WIDTH + .99, RUN - 1.98, .18, -.99, ZINC)
	var outline = roof_ring(31.8, 7.4, 39.9, DECK - .06)
	for section in [
		[31.8, 7.4, 39.9, 28.4, GLASS],
		[26., 16., 31.5, 31.5, ZINC],
		[26., 16., 31.5, 34.55, ZINC],
	]:
		var next = roof_ring(section[0], section[1], section[2], section[3])
		join_rings(outline, next, section[4])
		outline = next
	quad(outline[0], outline[1], outline[2], outline[3], ZINC)
	var high = roof_ring(4.7, 12.8, 33.9, 35.65)
	join_rings(roof_ring(4.7, 12.8, 33.9, 29.), high, ZINC)
	quad(high[0], high[1], high[2], high[3], ZINC)


func roof_ring(half_length, east, west, height):
	return [
		Vector3(-half_length, height, -east),
		Vector3(half_length, height, -east),
		Vector3(half_length, height, -west),
		Vector3(-half_length, height, -west)
	]


func join_rings(low, high, material):
	for i in 4:
		var j = (i + 1) % 4
		var n = ceili(low[i].distance_to(low[j]) / 3.) if material == GLASS else 1
		for k in n:
			var t = float(k) / n
			var end = float(k + 1) / n
			quad(
				low[i].lerp(low[j], t),
				low[i].lerp(low[j], end),
				high[i].lerp(high[j], end),
				high[i].lerp(high[j], t),
				material
			)


func elevation_y(y: float):
	return CORNICE + (y - CORNICE) * STRETCH if y > CORNICE else y


func quad(a: Vector3, b: Vector3, c: Vector3, d: Vector3, finish: int):
	if fitting_elevations:
		a.y = elevation_y(a.y)
		b.y = elevation_y(b.y)
		c.y = elevation_y(c.y)
		d.y = elevation_y(d.y)
	var normal = wall.basis * (b - a).cross(d - a).normalized()
	var index = vertices.size()
	var tag = Vector2(finish, panes)
	for point in [a, b, c, d]:
		vertices.append(wall * point)
		normals.append(normal)
		codes.append(tag)
	tex.append_array(PackedVector2Array([Vector2.ZERO, Vector2.RIGHT, Vector2.ONE, Vector2.DOWN]))
	indices.append_array(
		PackedInt32Array([index, index + 2, index + 1, index, index + 3, index + 2])
	)


func plane(x, y, w, h, z, finish):
	var a = Vector3(x - w * .5, y - h * .5, z)
	var b = a + Vector3.RIGHT * w
	quad(a, b, b + Vector3.UP * h, a + Vector3.UP * h, finish)


# Solid returns with an open back against the wall. z and front are absolute depths.
func box(x, y, z, w, h, front, finish):
	var a = Vector3(x - w * .5, y - h * .5, front)
	var b = a + Vector3.RIGHT * w
	var c = b + Vector3.UP * h
	var d = a + Vector3.UP * h
	var back = Vector3.FORWARD * (front - z)
	quad(a, b, c, d, finish)
	quad(b, b + back, c + back, c, finish)
	quad(a + back, a, d, d + back, finish)
	quad(d, c, c + back, d + back, finish)
	quad(a + back, b + back, b, a, finish)


func sash(x, y, z, w, h, dormer = false):
	panes += 1
	plane(x, y, w, h, z + .014, GLASS)
	for side in [-1., 1.]:
		box(x + side * (w * .5 + .046), y, z - .01, .10, h + .1, z + .145, STONE)
	box(x, y - h * .5 - .046, z - .01, w + .32, .108, z + .224, STONE)
	box(x, y + h * .5 + .037, z - .01, w + .27, .09, z + .15, STONE)
	if w > 1.9:
		box(x, y, z + .012, .101, h, z + .092, STONE)
	if dormer:
		for side in [-1., 1.]:
			box(x + side * (w * .5 + .095), y, -1.15, .15, h + .23, z + .195, ZINC)
		box(x, y + h * .5 + .094, -1.15, w + .39, .1, z + .21, ZINC)


func elevation(front):
	plane(0, (EAVES - 2.4) * .5, RUN, EAVES + 2.4, 0., BRICK)
	box(0, -.73, -.04, RUN, 2.92, .09, STONE)
	# Recessed windows and paired terra-cotta spandrels, in groups of three.
	for i in range(-10, 11):
		var x = BAY * i
		var tower = absi(i) in [5, 6, 7]
		var z = .43 if tower else 0.
		if tower:
			box(x, 15.42, -1.19, BAY, 16.68, z, BRICK)
			box(x, 23.78, z, BAY, .1, z + .06, STONE)
			for side in [-1., 1.]:
				box(x + .205 * side, 22.26, z, .09, 2.72, z + .126, STONE)
				box(x + 1.38 * side, 22.31, z, .117, 2.96, z + .129, STONE)
			box(x, 21.92, z, 2.74, .102, z + .11, STONE)
		if absi(i) > 1:
			sash(x, 2.02, 0., 2.48, 2.31)
			sash(x, 5.265, 0., 2.48, 2.04)
			for course in [1.0, 2.04, 3.14, 4.22, 5.265, 6.28]:
				plane(x, course, BAY, .112, .009, STONE)
		for storey in 4 if not tower else 5:
			var y = 8.51 + 3.21 * storey
			sash(x, y, z, 2.42, 2.205)
			if storey < 4:
				var finish = FLUTED if tower else SPANDREL
				box(x, y + 1.61, z, 2.57, .861, z + .049, finish)
				for side in [-1., 1.]:
					plane(x + side * 1.264, y + 1.61, .091, .94, z + .062, STONE)
				plane(x, y + 1.61, .091, .94, z + .067, STONE)
		if not tower:
			var w = 1.46 if absi(i) == 10 else 2.42
			sash(x, 21.294, -.042, w, 2.13, true)
	# Steps, cornices and a standing seam roof broken by two raised brick groups.
	for group in range(-3, 4):
		if absi(group) == 2:
			continue
		var x = group * 3. * BAY
		var w = 3. * BAY
		var a = Vector3(x - w * .5, EAVES, .013)
		var b = a + Vector3.RIGHT * w
		var slope = Vector3(0, RIDGE - EAVES, -1.05)
		quad(a, b, b + slope, a + slope, ZINC)
		box(x, RIDGE, -1.24, w, .113, -.955, ZINC)
		box(x, EAVES, -.02, w, .135, .138, STONE)
		box(x, 16.486, 0., w, .76, .194, STONE)
		box(x, 16.898, .07, w, .106, .294, STONE)
		box(x, 16.125, 0., w, .102, .224, STONE)
		for side in [-1., 1.]:
			box(x + (w * .5 - .22) * side, 18.945, 0., .11, 2.11, .108, STONE)
			box(x + (w * .5 - .12) * side, 18.945, 0., .077, 2.11, .089, STONE)
	for side in [-1., 1.]:
		var span = BAY * 9.
		var center = side * BAY * 6.
		box(center, 6.871, -.03, span, .878, .256, STONE)
		box(center, 7.298, 0., span, .169, .357, STONE)
		box(center, 6.467, 0., span, .106, .302, STONE)
		box(center, 6.78, .223, span, .038, .268, IRON)
	if not front:
		# Secondary elevation is approximate. The Thompson portal is separate.
		plane(0, 3.671, 3. * BAY, 7.342, .051, STONE)
		for i in [-1., 0., 1.]:
			sash(i * BAY, 5.265, .052, 2.48, 2.04)
			sash(i * BAY, 1.782, .052, 2.48, 2.983)


func end_wall(south):
	plane(0, (EAVES - 2.4) * .5, WIDTH, EAVES + 2.4, 0., BRICK)
	for side in [-1., 1.]:
		var x = side * (WIDTH * .5 - 1.91)
		box(x, 6.91, 0., 3.82, .91, .26, STONE)
		box(x, 7.31, 0., 3.82, .16, .346, STONE)
		box(x, 16.47, 0., 3.82, .763, .21, STONE)
		box(x, 16.894, 0., 3.82, .11, .294, STONE)
		sash(x, 2.02, 0., 2.42, 2.28)
		sash(x, 5.265, 0., 2.42, 2.04)
		for row in 4:
			sash(x, 8.51 + row * 3.21, 0., 2.42, 2.205)
			if row < 2:
				plane(x, 10.12 + row * 3.21, 2.56, .88, .035, SPANDREL)
		sash(x - side * .462, 21.294, -.035, 1.46, 2.13, true)
		var flat = Vector3(side * WIDTH * .5, EAVES, 0.)
		var tip = flat + Vector3(-side * 1.05, RIDGE - EAVES, -1.05)
		var mid = Vector3(0, EAVES, 0.)
		var top = Vector3(0, RIDGE, -1.05)
		if side > 0.:
			quad(mid, flat, tip, top, ZINC)
		else:
			quad(flat, mid, top, tip, ZINC)
	var z = 4.1 if south else .14
	box(0, 10.738, -1.1, 19.57, 26.27, z, BRICK)
	box(0, 23.83, z - .12, 19.69, .17, z + .122, STONE)
	for course in [1.0, 2.04, 3.14, 4.22, 5.265, 6.28, 7.22]:
		box(0, course, -.01, 19.62, .11, z + .06, STONE)
		plane(0, course, WIDTH, .092, .009, STONE)
	for i in [-2, -1, 0, 1, 2]:
		var x = 3.55 * i
		for row in 6:
			sash(x, 2.02 + row * 3.22, z, 1.48, 2.04)
		box(x, 21.742, z, 1.96, .119, z + .102, STONE)


func portal():
	var w = 1.5 * BAY
	var opening = 3.76
	var z = 1.36
	# The lintel follows a low segmental arch. Extrude the intrados to the door.
	for step in 24:
		var x = (step / 12. - 1.) * opening
		var end = ((step + 1) / 12. - 1.) * opening
		var a = Vector3(x, 3.477 - .669 * (x / opening) ** 2, z)
		var b = Vector3(end, 3.477 - .669 * (end / opening) ** 2, z)
		quad(a, b, Vector3(end, 4.25, z), Vector3(x, 4.25, z), STONE)
		quad(a + Vector3.FORWARD * 1.26, b + Vector3.FORWARD * 1.26, b, a, STONE)
	for side in [-1., 1.]:
		box(side * (opening + w) * .5, 1.934, -.07, w - opening, 4.64, z, STONE)
		var x = side * 4.835
		box(x, 2.065, z, .45, 1.55, z + .174, IRON)
		box(x, 2.067, z + .175, .38, 1.37, z + .418, LAMP)
		for rail in [-.195, .195]:
			box(x + rail, 2.067, z + .168, .039, 1.45, z + .453, IRON)
		for rail in [-.68, -.46, .44, .68]:
			box(x, 2.067 + rail, z + .15, .46, .047, z + .454, IRON)
	# A single interior across the glazed pair, with a perimeter shadow reveal.
	box(0, 1.69, 0., 7.55, 3.59, .142, IRON)
	for bay in [-1., 0., 1.]:
		var center = bay * 2.244
		box(center, 1.594, .142, 2.211, 2.769, .191, OAK)
		plane(center, 1.591, 2.12, 2.445, .195, PORTAL)
		box(center, 1.6, .183, .195, 2.49, .267, OAK)
		box(center, 1.55, .244, .024, 2.577, .27, IRON)
		box(center, .453, .171, 2.14, .247, .241, OAK)
		box(center, .332, .173, 2.162, .132, .255, BRASS)
		for side in [-1., 1.]:
			var x = center + side * .549
			box(center + side * 1.046, 1.59, .186, .147, 2.53, .255, OAK)
			box(x, 1.287, .195, .887, .101, .262, OAK)
			box(x, 1.227, .21, .868, .026, .269, BRASS)
			box(x - side * .344, 1.26, .197, .042, .41, .354, BRASS)
			for y in [1.07, 1.45]:
				box(x - side * .344, y, .194, .064, .045, .343, IRON)
		box(center, 2.746, .157, 2.207, .179, .22, OAK)
		plane(center, 3.032, 2.05, .341, .176, PORTAL)
		box(center, 3.218, .142, 2.209, .081, .205, BRASS)
		sash(bay * BAY, 5.255, .354, 2.33, 1.94)
		box(bay * BAY, 6.926, -.03, BAY, 1.047, .92, STONE)
	for i in [-1.5, -.5, .5, 1.5]:
		box(i * BAY, 5.85, 0., .741, 3.203, 1.16, STONE)
		box(i * BAY, 6.072, .9, .472, 3.749, 1.46, STONE)
	box(0, 4.148, .11, 2. * w, .23, z + .072, STONE)
	box(0, .116, .13, 7.514, .29, z + .311, STONE)
	# Follow the sampled apron grade and meet the existing pedestrian path.
	var left = Vector3(-4.2, .245, z + .15)
	var right = Vector3(4.2, .245, z + .15)
	var start = Vector3(-4.2, -.002, 9.4)
	var end = Vector3(4.2, .191, 9.4)
	quad(left, start, end, right, STONE)
	var down = Vector3.DOWN * .65
	quad(left + down, start + down, start, left, STONE)
	quad(end + down, right + down, right, end, STONE)
	quad(start + down, end + down, end, start, STONE)


func inscription():
	# Keep the name in the portal mesh. No per-frame text layout or font asset.
	var text = TextMesh.new()
	text.text = "M U N G E R    G R A D U A T E    R E S I D E N C E S"
	text.font = ThemeDB.fallback_font
	text.font_size = 52
	text.depth = .0
	text.pixel_size = .0054
	text.curve_step = 3.2
	var arrays = text.get_mesh_arrays()
	var start = vertices.size()
	for point in arrays[Mesh.ARRAY_VERTEX]:
		vertices.append(wall * (point + Vector3(0, 3.78, 1.376)))
		normals.append(wall.basis.z)
		codes.append(Vector2(IRON, 0))
		tex.append(Vector2.ZERO)
	for i in arrays[Mesh.ARRAY_INDEX]:
		indices.append(start + i)


func grade(x):
	return -.124 + .024 * x - .00018 * x * x


func forecourt():
	# Place the young trees in the private planting strips. Keep clear of the
	# existing path, benches, bins, road and sidewalk at the edge of the block.
	var positions = [-33.6, -25.7, -16.8, -8.3, 7.66, 15.36, 23.5, 32.5]
	var trees = MultiMeshInstance3D.new()
	trees.name = "ThompsonLindens"
	var batch = MultiMesh.new()
	batch.transform_format = MultiMesh.TRANSFORM_3D
	batch.use_colors = true
	batch.mesh = load("res://sherpai_ann_arbor/trees/tree_mid-linden-1.res")
	batch.instance_count = positions.size()
	var placements: Array[Transform3D] = []
	var tints = PackedColorArray()
	var rng = RandomNumberGenerator.new()
	rng.seed = 540
	for i in positions.size():
		var x = positions[i]
		var scale = rng.randf_range(.89, 1.228)
		var basis = Basis(Vector3.UP, rng.randf_range(0, TAU))
		var point = wall * Vector3(x, grade(x), rng.randf_range(2.9, 3.6))
		placements.append(Transform3D(basis.scaled(Vector3.ONE * scale), point))
		tints.append(Color(rng.randf_range(.69, 1.07), 1., rng.randf_range(.58, .89)))
	trees.set_meta("placements", placements)
	trees.set_meta("tints", tints)
	trees.multimesh = batch
	trees.visibility_range_end = 155.
	model.add_child(trees)
	trees.owner = model
	for side in [-1., 1.]:
		# A short return fence with stone-capped brick piers at each corner.
		for post in [30.53, 38.21]:
			var x = side * post
			box(x, grade(x) + .59, 4.9, .66, 1.63, 5.56, BRICK)
			box(x, grade(x) + 1.446, 4.861, .748, .138, 5.61, STONE)
		var foot = grade(34.37 * side)
		for y in [.274, 1.094]:
			box(34.37 * side, foot + y, 5.155, 7.44, .061, 5.228, IRON)
		for n in 38:
			box((30.93 + n * .186) * side, foot + .639, 5.161, .028, .92, 5.205, IRON)
		for i in 34:
			var x = (5.99 + i) * side
			var y = grade(x)
			box(x, y - .169, .24, 1., .65, 3.977, LOAM)
			box(x, y - .144, 3.917, 1., .653, 4.154, STONE)
			for tuft in 16:
				var p = Vector3(x + rng.randf_range(-.49, .49), y + .14, rng.randf_range(.67, 3.71))
				var len = rng.randf_range(.143, .381)
				for angle in 4:
					var v = Vector3(cos(angle * 1.57 + x), 0, sin(angle * 1.57 + x))
					var w = v.cross(Vector3.UP) * .092
					var tip = p + (Vector3.UP + v * .841) * len
					quad(p - w, p + w, tip + w * .13, tip - w * .13, GRASS)
