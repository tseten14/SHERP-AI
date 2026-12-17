extends RefCounted
# Authoring only. Points are millimetres relative to the midpoint of the
# eye joints on the 62.28 mm reference rig. Scale to each wearer's eyes.
const RING = 8
const SAMPLES = 40
const ACCENT = Color("#b49a74")


static func add(rig: Node3D, role: String):
	if role not in ["walker", "hiker", "pedestrian"]:
		return
	var skeleton: Skeleton3D = rig.find_children("*", "Skeleton3D", true, false)[0]
	var head = skeleton.find_bone("head")
	var inverse = skeleton.get_bone_global_rest(head).affine_inverse()
	var left = (inverse * skeleton.get_bone_global_rest(skeleton.find_bone("eye_L"))).origin
	var right = (inverse * skeleton.get_bone_global_rest(skeleton.find_bone("eye_R"))).origin
	var attachment = BoneAttachment3D.new()
	attachment.name = "Eyewear"
	skeleton.add_child(attachment)
	attachment.owner = rig
	attachment.bone_name = "head"
	for dark in [false, true]:
		var pair = MeshInstance3D.new()
		pair.name = "Shades" if dark else "Frames"
		pair.mesh = build(dark)
		pair.position = (left + right) * .5
		pair.scale = Vector3.ONE * (left.distance_to(right) / .06228)
		pair.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		pair.visibility_range_end = 20.
		pair.hide()
		attachment.add_child(pair)
		pair.owner = rig


static func finish(roughness, metal):
	var material = StandardMaterial3D.new()
	material.vertex_color_use_as_albedo = true
	material.vertex_color_is_srgb = true
	material.metallic = metal
	material.roughness = roughness
	material.cull_mode = BaseMaterial3D.CULL_DISABLED
	return material


# Sweep connected round wire with a transported cross-section. Closed rims
# stay in the front plane. The side pieces turn down behind each ear.
static func wire(tool, start, path, radius, tint, closed = false):
	var axis = Vector3.BACK if closed else Vector3.UP
	for i in path.size():
		var prev = path[i - 1] if i or closed else path[i]
		var next = path[(i + 1) % path.size()] if i + 1 < path.size() or closed else path[i]
		var tangent = (next - prev).normalized()
		axis = (axis - tangent * axis.dot(tangent)).normalized()
		var across = tangent.cross(axis)
		for j in RING:
			var angle = TAU * j / RING
			var normal = axis * cos(angle) + across * sin(angle)
			tool.set_color(tint)
			tool.set_normal(normal)
			tool.add_vertex((path[i] + radius * normal) * .001)
	for i in range(path.size() if closed else path.size() - 1):
		var row = start + i * RING
		var next = start + ((i + 1) % path.size()) * RING
		for j in RING:
			var k = (j + 1) % RING
			for index in [row + j, next + j, next + k, row + j, next + k, row + k]:
				tool.add_index(index)
	return start + RING * path.size()


# Bow the rim around the cheeks, with a flatter brow and a deeper lower arc.
static func rim(side, dark):
	var points = PackedVector3Array()
	var width = 26.1 if dark else 24.5
	for i in SAMPLES:
		var angle = TAU * i / SAMPLES
		var c = cos(angle)
		var s = sin(angle)
		var x = 36.5 + width * signf(c) * pow(absf(c), .65 if dark else .78)
		var y = (18. if s > 0. else 21.) * signf(s) * pow(absf(s), .64 if dark else .82)
		if not dark:
			y *= .88
		x += .092 * y
		y += (x - 36.5) * .056
		points.append(Vector3(side * x, y, 33.6 - .0042 * x * x + .045 * y))
	return points


static func lens(tool, points, side):
	var start = 0 if side < 0 else SAMPLES + 1
	# Opaque tinted glass. Convex highlights and a subtle sky to ground
	# gradient avoid transparent sorting against eyelashes and hair.
	for p in [Vector3(side * 36.5, 0., 28.2)] + Array(points):
		tool.set_color(Color("#1c1617").lerp(Color("#364854"), clampf((p.y + 20.) / 38., 0., 1.)))
		tool.set_normal(Vector3(p.x * .0084, p.y * .005 - .045, 1.).normalized())
		tool.add_vertex((p - Vector3.BACK * .45) * .001)
	for i in SAMPLES:
		var a = start + 1 + i
		var b = start + 1 + (i + 1) % SAMPLES
		tool.add_index(start)
		tool.add_index(b if side > 0 else a)
		tool.add_index(a if side > 0 else b)


static func build(dark):
	var frame = SurfaceTool.new()
	var glass = SurfaceTool.new()
	frame.begin(Mesh.PRIMITIVE_TRIANGLES)
	frame.set_material(finish(.28, .13) if dark else finish(.34, .58))
	if dark:
		glass.begin(Mesh.PRIMITIVE_TRIANGLES)
		glass.set_material(finish(.12, .31))
	var tint = Color("#211e1d") if dark else Color("#644a39")
	var offset = 0
	for side in [-1, 1]:
		var outline = rim(side, dark)
		offset = wire(frame, offset, outline, 1.85 if dark else 1.03, tint, true)
		if dark:
			lens(glass, outline, side)
		var hinge = outline[2]
		var arm = [
			hinge,
			Vector3(67. * side, hinge.y, 14.),
			Vector3(69. * side, hinge.y, 8.),
			Vector3(72. * side, 5., -29.),
			Vector3(74. * side, 4., -62.),
			Vector3(75. * side, 2., -80.),
			Vector3(75. * side, -2., -91.),
			Vector3(74. * side, -13., -105.),
			Vector3(73. * side, -22., -115.)
		]
		offset = wire(frame, offset, arm, 1.96 if dark else 1.16, tint)
		offset = wire(frame, offset, [arm[1], arm[2]], 2.15 if dark else 1.45, ACCENT)
		offset = wire(frame, offset, arm.slice(5), 2.15, Color("#32271f"))
	var bridge = []
	for i in 13:
		var u = i / 6. - 1.
		bridge.append(Vector3(u * (11.7 if dark else 13.), 9. - 4.5 * u * u, 35. - 2. * u * u))
	wire(frame, offset, bridge, 1.93 if dark else 1.14, tint)
	var mesh = frame.commit()
	if dark:
		glass.commit(mesh)
	return mesh
