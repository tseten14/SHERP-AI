extends RefCounted

# Pack-time model. Only the two-surface mesh and instance transforms enter the city.
const SIDES = 18
const SPIRAL = 2.39996323
var mesh: ArrayMesh
var rng = RandomNumberGenerator.new()


func install(root, positions, furniture):
	if positions.is_empty():
		return
	if not mesh:
		mesh = build()
	var transforms = []
	for p in positions:
		var angle = fposmod(p.x * 1.73 + p.z * 2.43, TAU)
		transforms.append(Transform3D(Basis(Vector3.UP, angle), p))
	furniture.instances(root, mesh, transforms, "StreetPlanters", 78.)


func direction(angle):
	return Vector3(cos(angle), 0, sin(angle))


func material(roughness):
	var m = StandardMaterial3D.new()
	m.vertex_color_use_as_albedo = true
	m.vertex_color_is_srgb = true
	m.roughness = roughness
	return m


func stone():
	# Wrap the noise around a cylinder so the granules join at the UV seam.
	var noise = FastNoiseLite.new()
	noise.seed = 1141
	noise.frequency = .092
	var image = Image.create(128, 64, false, Image.FORMAT_RGB8)
	for x in 128:
		var radial = direction(x * TAU / 128.) * 21.
		for y in 64:
			var grain = noise.get_noise_3d(radial.x, y, radial.z)
			var pit = rng.randf()
			var shade = clampf(
				.87 + .17 * grain + .16 * (pit - .5) - (.23 if pit < .045 else 0.), .44, 1.
			)
			image.set_pixel(x, y, Color(shade, shade, shade))
	image.generate_mipmaps()
	image.compress(Image.COMPRESS_S3TC)
	return ImageTexture.create_from_image(image)


func ceramic(tool):
	# Recessed foot, tapered wall, undercut shadow, rolled rim and dark potting soil.
	var profile = [
		[.237, 0., "#4e463c"],
		[.237, .045, "#64594c"],
		[.271, .062, "#978772"],
		[.352, .457, "#ae9c82"],
		[.351, .476, "#70604f"],
		[.367, .484, "#c2ae95"],
		[.37, .525, "#baa78e"],
		[.353, .541, "#d0bea2"],
		[.318, .538, "#b5a085"],
		[.311, .495, "#574433"]
	]
	for i in SIDES:
		var a = direction(i * TAU / SIDES)
		var b = direction((i + 1) * TAU / SIDES)
		for k in range(profile.size() - 1):
			for corner in [0, 1, 3, 0, 3, 2]:
				var section = profile[k + (corner >> 1)]
				var next = corner & 1
				tool.set_color(Color(section[2]))
				tool.set_uv(Vector2(float(i + next) / SIDES, section[1] * 1.75))
				tool.add_vertex((b if next else a) * section[0] + Vector3.UP * section[1])
		tool.set_color(Color("#49392d"))
		for point in [Vector3.ZERO, a * .311, b * .311]:
			tool.add_vertex(Vector3.UP * .495 + point)


func triangle(tool, a, b, c, color):
	tool.set_color(color)
	tool.add_vertex(a)
	tool.add_vertex(b)
	tool.add_vertex(c)


func leaves(tool):
	# Each blade folds along its midrib. Outer leaves arch over the rim.
	for i in 68:
		var axis = direction(i * SPIRAL)
		var outer = i < 28
		var radius = rng.randf_range(.39, .457) if outer else rng.randf_range(.18, .355)
		var h = rng.randf_range(.37, .61) if outer else rng.randf_range(.68, .97)
		var base = axis * (.235 if outer else .054) + Vector3.UP * .495
		var ridge = (
			axis * (.35 if outer else radius * .63)
			+ Vector3.UP * (.669 if outer else .47 + (h - .47) * .81)
		)
		var tip = axis * radius + Vector3.UP * h
		var width = axis.cross(Vector3.UP) * rng.randf_range(.029, .067)
		var edge = ridge - Vector3.UP * .026
		var shade = Color("#385736").lerp(Color("#84904a"), rng.randf())
		for sign_side in [-1, 1]:
			var flank = edge + width * sign_side
			var tone = shade.darkened(.14) if sign_side < 0 else shade
			triangle(tool, base, ridge, flank, tone.darkened(.10))
			triangle(tool, ridge, tip, flank, tone)


func flowers(tool):
	for i in 13:
		var axis = direction(i * SPIRAL + .83)
		var stem = axis * rng.randf_range(.105, .292)
		var base = stem * .68 + Vector3.UP * .495
		var center = stem + Vector3.UP * rng.randf_range(.785, 1.041)
		var side = axis.cross(Vector3.UP)
		var normal = (Vector3.UP + axis * rng.randf_range(.44, 1.24)).normalized()
		var across = normal.cross(side)
		var edge = side * .004
		var green = Color("#526a3b")
		triangle(tool, base - edge, base + edge, center + edge, green)
		triangle(tool, base - edge, center + edge, center - edge, green)
		var petal = Color(["#de874b", "#e4bc69", "#b55437", "#e5cca0"][i % 4])
		var radius = rng.randf_range(.041, .062)
		for k in 8:
			var angle = k * TAU / 8.
			var next = angle + TAU / 8.
			var axis_p = side * cos(angle) + across * sin(angle)
			var mid = center + axis_p * radius * .58
			var width = normal.cross(axis_p) * radius * .255
			var end = center + axis_p * radius + normal * rng.randf_range(.002, .015)
			triangle(tool, center, mid - width, end, petal)
			triangle(tool, center, end, mid + width, petal.darkened(.075))
			var pollen = (side * cos(next) + across * sin(next)) * .014
			triangle(
				tool,
				center + normal * .013,
				center + axis_p * .014,
				center + pollen,
				Color("#8f571f")
			)


func build():
	rng.seed = 68141
	var model = ArrayMesh.new()
	var tool = SurfaceTool.new()
	tool.begin(Mesh.PRIMITIVE_TRIANGLES)
	ceramic(tool)
	var pot = material(.84)
	pot.albedo_texture = stone()
	tool.set_material(pot)
	tool.generate_normals()
	tool.commit(model)
	tool.begin(Mesh.PRIMITIVE_TRIANGLES)
	leaves(tool)
	flowers(tool)
	var foliage = material(.64)
	foliage.cull_mode = BaseMaterial3D.CULL_DISABLED
	tool.set_material(foliage)
	tool.generate_normals()
	tool.commit(model)
	return model
