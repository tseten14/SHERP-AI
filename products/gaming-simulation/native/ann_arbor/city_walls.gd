extends RefCounted

# Authoring only. Preserve the pilot's sculpted reveals, shop display cases,
# signed frontages, campuses and collision geometry. Read the footprint LUT
# at the centroid of each triangle, slightly on the inside of the wall.
const TARGETS = ["red", "cream", "office", "0", "1", "2", "3", "4", "red_pier", "cream_pier"]
var finish = ShaderMaterial.new()
var matched := 0
var fallback := 0
var directory: String


func setup(build, rooms, pack_texture):
	directory = build
	finish.shader = preload("res://ann_arbor/city_walls.gdshader")
	finish.set_shader_parameter("rooms", rooms)
	for surface in ["brick", "ashlar", "panel", "siding", "shingles"]:
		var image = Image.load_from_file(build.path_join(surface + ".png"))
		if not image or image.is_empty():
			return false
		var detail = pack_texture.call(ImageTexture.create_from_image(image), "linear")
		if not detail:
			return false
		finish.set_shader_parameter(surface, detail)
	return true


func owner_at(raster, table, p):
	var id = raster.get_pixel(clampi(int(p.x * 5), 0, 799), clampi(int(-p.z * 5), 0, 799)).r8
	return table[id] if id > 0 and id < table.size() else []


# Remove generic sill boxes where the street survey calls for a solid
# parapet or grouped steel windows. Keep the glass, columns and shop signs.
func clear_sills(scene, raster, table):
	for group in scene.find_children("FacadeRelief*", "MultiMeshInstance3D", true, false):
		var original = group.multimesh
		var kept = []
		for i in original.instance_count:
			var t = original.get_instance_transform(i)
			var row = owner_at(raster, table, t.origin)
			if row.is_empty() or not row[2] in ["way/485972927", "way/493526521"]:
				kept.append(i)
		if kept.size() == original.instance_count:
			continue
		if kept.is_empty():
			group.free()
			continue
		var batch = MultiMesh.new()
		batch.transform_format = MultiMesh.TRANSFORM_3D
		batch.use_colors = true
		batch.mesh = original.mesh
		batch.instance_count = kept.size()
		for j in kept.size():
			batch.set_instance_transform(j, original.get_instance_transform(kept[j]))
			batch.set_instance_color(j, original.get_instance_color(kept[j]))
		group.multimesh = batch


func reface(scene, key):
	var path = directory.path_join(key + ".walls")
	var raster = Image.load_from_file(path + ".png")
	var table = JSON.parse_string(FileAccess.get_file_as_string(path + ".json"))
	if not raster or not table:
		return false
	clear_sills(scene, raster, table)
	for node in scene.find_children("*", "MeshInstance3D", true, false):
		var label = str(node.name)
		var shop = label in ["storefront", "cafe", "bank"]
		if not shop and not label in TARGETS:
			continue
		var pier = label.ends_with("_pier")
		var source = node.mesh.surface_get_arrays(0)
		var indices = source[Mesh.ARRAY_INDEX]
		var points = source[Mesh.ARRAY_VERTEX]
		var normals = source[Mesh.ARRAY_NORMAL]
		var coords = source[Mesh.ARRAY_TEX_UV]
		var verts = PackedVector3Array()
		var dirs = PackedVector3Array()
		var uv = PackedVector2Array()
		var attr = PackedVector2Array()
		var indexed = indices != null and indices.size() > 0
		var count = indices.size() if indexed else points.size()
		for i in range(0, count, 3):
			var center = Vector3.ZERO
			var start = indices[i] if indexed else i
			for j in range(i, i + 3):
				var k = indices[j] if indexed else j
				center += points[k]
				verts.append(points[k])
				dirs.append(normals[k])
				var t = coords[k]
				uv.append(
					t if shop else Vector2(t.x * (1. if label.is_valid_int() else 3.), 1. - t.y)
				)
			var p = center / 3. - normals[start] * .17
			var row = owner_at(raster, table, p)
			var fingerprint = Vector2(0x995c44, 0)
			if not row.is_empty():
				fingerprint = Vector2(row[0], row[1])
				var site = row[2]
				if shop:
					# Shop trim codes correspond to the four reviewed corners.
					fingerprint.y = (
						{
							"way/485972927": 1,
							"way/488659508": 2,
							"way/493526513": 3,
							"way/493526521": 4
						}
						. get(site, 5 + (int(row[1]) % 23))
					)
				elif site == "way/485972927":
					fingerprint.y = 9 * 256
				elif site == "way/493526521" and not pier:
					# Two upper floors above the shops, grouped steel sash.
					for j in range(i, i + 3):
						uv[j] = Vector2(uv[j].x * .667, (verts[j].y - 19.12) * 2. / (31.70 - 19.12))
				matched += 1
			else:
				fallback += 1
			if pier:
				fingerprint.y = 9 * 256
			for j in 3:
				attr.append(fingerprint)
		var arrays = []
		arrays.resize(Mesh.ARRAY_MAX)
		arrays[Mesh.ARRAY_VERTEX] = verts
		arrays[Mesh.ARRAY_NORMAL] = dirs
		arrays[Mesh.ARRAY_TEX_UV] = uv
		arrays[Mesh.ARRAY_TEX_UV2] = attr
		var baked = ArrayMesh.new()
		baked.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES, arrays)
		baked.surface_set_material(0, node.mesh.surface_get_material(0) if shop else finish)
		node.mesh = baked
		if not shop:
			node.name = "Elevation_" + label
	return true
