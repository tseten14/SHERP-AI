extends RefCounted

# The footprint and four component parts were all extruded in the pilot.
# Replace just the visible shells. Keep the original physics bodies in place.
var source
var outline: PackedVector2Array
var surface = SurfaceTool.new()


func _init(build):
	source = (
		JSON.parse_string(FileAccess.get_file_as_string(build.path_join("landmarks.json"))).tower
	)
	outline = ring(source.outline)


func ring(vertices):
	var points = PackedVector2Array()
	for v in vertices:
		points.append(Vector2(v[0], v[1]))
	return points


func inside(p, margin = .11):
	var xy = Vector2(p.x, -p.z)
	if Geometry2D.is_point_in_polygon(xy, outline):
		return true
	for i in outline.size():
		if (
			xy.distance_to(Geometry2D.get_closest_point_to_segment(xy, outline[i - 1], outline[i]))
			< margin
		):
			return true
	return false


func remove_parent(node):
	var original = node.mesh.surface_get_arrays(0)
	var index = original[Mesh.ARRAY_INDEX]
	var vertices = original[Mesh.ARRAY_VERTEX]
	var indexed = index != null and index.size() > 0
	var count = index.size() if indexed else vertices.size()
	var keep = PackedInt32Array()
	for i in range(0, count, 3):
		var centroid = Vector3.ZERO
		for j in range(i, i + 3):
			centroid += vertices[index[j] if indexed else j]
		if not inside(centroid / 3.):
			for j in range(i, i + 3):
				keep.append(index[j] if indexed else j)
	if keep.size() == count:
		return
	if keep.is_empty():
		node.visible = false
		return
	original[Mesh.ARRAY_INDEX] = keep
	var filtered = ArrayMesh.new()
	filtered.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, original)
	filtered.surface_set_material(0, node.mesh.surface_get_material(0))
	node.mesh = filtered


func point(p, h, uv, n, code):
	surface.set_normal(n)
	surface.set_uv(uv)
	surface.set_uv2(code)
	surface.add_vertex(Vector3(p.x, h, -p.y))


func floor_band(a, b, bottom, top, levels, base):
	var delta = b - a
	var normal = Vector3(delta.y, 0, delta.x).normalized()
	var width = roundf(delta.length() / 2.38)
	var style = Vector2(0xdacbb1, 12 * 256 + 95)
	if base:
		style = Vector2(0xd4c3a7, 1 * 256 + 30)
		width = maxf(1., roundf(delta.length() / 5.75))
	for corner in [0, 1, 2, 0, 2, 3]:
		var left = corner < 2
		var upper = corner == 1 or corner == 2
		point(
			a if left else b,
			top if upper else bottom,
			Vector2(0. if left else width, levels if upper else 0.),
			normal,
			style
		)


# The original shopfront baker also placed cornice strips along the
# ten-storey parent outline. Remove only those, before adding stepped caps.
func remove_cornice(scene):
	for node in scene.find_children("*", "MultiMeshInstance3D", true, false):
		if not node.name in ["trim", "stonework"]:
			continue
		var old = node.multimesh
		var rows = old.buffer
		var stride = 12 + 4 * int(old.use_colors) + 4 * int(old.use_custom_data)
		var keep = PackedFloat32Array()
		for i in old.instance_count:
			var j = i * stride
			var pos = Vector3(rows[j + 3], rows[j + 7], rows[j + 11])
			if absf(pos.y - source.parts[0].roof) < .4 and inside(pos, .65):
				continue
			keep.append_array(rows.slice(j, j + stride))
		if keep.is_empty():
			node.free()
		elif keep.size() != rows.size():
			var batch = old.duplicate()
			batch.instance_count = keep.size() / stride
			batch.buffer = keep
			node.multimesh = batch


func apply(scene, key, finish):
	if key != source.key:
		return true
	remove_cornice(scene)
	for node in scene.find_children("*", "MeshInstance3D", true, false):
		if (
			node.name
			in [
				"red",
				"cream",
				"office",
				"red_pier",
				"cream_pier",
				"roof",
				"storefront",
				"cafe",
				"bank"
			]
		):
			remove_parent(node)
	surface.begin(Mesh.PRIMITIVE_TRIANGLES)
	# Shared base and one continuous two-storey entrance arcade. The four
	# polygons only diverge above that joint, preventing duplicate windows.
	for i in outline.size():
		floor_band(outline[i - 1], outline[i], source.base - .57, source.base + 6.7, 1., true)
	for part in source.parts:
		var polygon = ring(part.outline)
		if part.levels > 2:
			for i in polygon.size():
				floor_band(
					polygon[i - 1], polygon[i], source.base + 6.7, part.roof, part.levels - 2, false
				)
		var indices = Geometry2D.triangulate_polygon(polygon)
		if indices.is_empty():
			return false
		indices.reverse()
		for i in indices:
			point(polygon[i], part.roof, polygon[i] / 3.2, Vector3.UP, Vector2(0x81786b, 11 * 256))
	var node = MeshInstance3D.new()
	node.name = "Elevation_FirstNational"
	node.mesh = surface.commit()
	node.mesh.surface_set_material(0, finish)
	surface.clear()
	scene.add_child(node)
	node.owner = scene
	return true
