extends RefCounted
# Ribbed cuff and a soft, off-centre crown. Cross sections are in millimetres
# relative to the head joint. Leave the ponytail clear at the back.
const RINGS = [
	[84, 80, 103],
	[83, 89, 111],
	[87, 94, 116],
	[117, 94, 115],
	[122, 92, 113],
	[123, 86, 107],
	[130, 87, 108],
	[149, 83, 104],
	[168, 74, 94],
	[187, 60, 80],
	[199, 42, 61],
	[207, 20, 33],
	[205, 0, 0]
]
const SEGMENTS = 96


static func add(rig: Node3D, role: String):
	if role not in ["hiker", "pedestrian"]:
		return
	var parent = rig.find_child("Eyewear", true, false)
	var tool = SurfaceTool.new()
	tool.begin(Mesh.PRIMITIVE_TRIANGLES)
	var yarn = StandardMaterial3D.new()
	yarn.vertex_color_use_as_albedo = true
	yarn.roughness = .93
	yarn.cull_mode = BaseMaterial3D.CULL_DISABLED
	yarn.albedo_color = Color("#843722" if role == "hiker" else "#262e3a")
	tool.set_material(yarn)
	for i in RINGS.size():
		var ring = RINGS[i]
		var t = smoothstep(115., 205., ring[0])
		for j in SEGMENTS:
			var theta = TAU * j / SEGMENTS
			var rib = float(j % 2) if i < 5 else .3 * sin(8. * theta + t * 2.)
			var x = (ring[1] + rib * 1.4) * sin(theta) + t * 4.
			var y = ring[0] + 12. * cos(theta) * (1. - t) + t * 2. * sin(theta * 5.)
			var z = (ring[2] + rib) * cos(theta) - 6. - t * 19.
			var tone = .78 + .17 * rib + t * .12
			tool.set_color(Color(tone, tone, tone))
			var point = Vector3(x, y, z) * .001
			tool.add_vertex(point * (.96 if role == "hiker" else 1.))
			if i > 0:
				var a = (i - 1) * SEGMENTS + j
				var b = (i - 1) * SEGMENTS + (j + 1) % SEGMENTS
				for index in [a, a + SEGMENTS, b, b, a + SEGMENTS, b + SEGMENTS]:
					tool.add_index(index)
	tool.generate_normals()
	var cap = MeshInstance3D.new()
	cap.name = "KnitCap"
	cap.mesh = tool.commit()
	cap.visibility_range_end = 56.
	cap.hide()
	parent.add_child(cap)
	cap.owner = rig
