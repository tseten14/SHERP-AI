extends RefCounted

const SURFACES = {
	"paint": 0,
	"crosswalk": 0,
	"lane_dash": 0,
	"approach": 0,
	"apron": 1,
	"path": 2,
	"lawn": 3,
	"tree_well": 4,
	"ground": 5
}
var folder: String
var cells: Dictionary
var load_map: Callable
var roughness: Texture2D
var cracks: Texture2D
var weathering: Texture2D
var planter = preload("res://ann_arbor/planter.gd").new()


func _init(directory: String, pack_texture: Callable):
	folder = directory.path_join("street-finish")
	cells = JSON.parse_string(FileAccess.get_file_as_string(folder.path_join("cells.json")))
	load_map = pack_texture
	roughness = data_map(
		directory.get_base_dir().path_join("art/phase1/material/asphalt_04_rough_1k.jpg")
	)
	cracks = data_map(folder.path_join("fractures.png"))
	weathering = data_map(directory.path_join("materials/asphalt_albedo.png"))


func data_map(path):
	var image = Image.load_from_file(path)
	if image == null or image.is_empty():
		return null
	return load_map.call(ImageTexture.create_from_image(image), "linear")


func apply(root, key, digest):
	if (
		not cells.has(key)
		or cells[key].sha256 != digest
		or not (cracks and roughness and weathering)
	):
		push_error("Bake street_finish.py against this city before packing " + key)
		return false
	for node in root.find_children("*", "MeshInstance3D", true, false):
		if node.name != "asphalt" and not SURFACES.has(node.name):
			continue
		var source = node.mesh.surface_get_material(0)
		if not source is StandardMaterial3D:
			continue
		var finish = ShaderMaterial.new()
		if node.name == "asphalt":
			finish.shader = preload("res://ann_arbor/pavement.gdshader")
			if cells[key].surface:
				var mask = data_map(folder.path_join(key + ".png"))
				if not mask:
					return false
				finish.set_shader_parameter("distress", mask)
			finish.set_shader_parameter("surface_color", source.albedo_texture)
			finish.set_shader_parameter("normal_detail", source.normal_texture)
			finish.set_shader_parameter("rough_map", roughness)
			finish.set_shader_parameter("fractures", cracks)
			finish.set_shader_parameter("weathering", weathering)
		else:
			finish.shader = preload("res://ann_arbor/streetscape.gdshader")
			finish.set_shader_parameter("kind", SURFACES[node.name])
			finish.set_shader_parameter("aggregate", roughness)
			finish.set_shader_parameter("finish", source.albedo_texture)
			finish.set_shader_parameter("color", source.albedo_color)
		node.mesh.surface_set_material(0, finish)
	return true


func furnish(root, key, mapped, furniture):
	var placements = mapped.duplicate()
	var planters = []
	for item in cells[key].placements:
		if item.kind == "planter":
			var p = item.position
			planters.append(Vector3(p[0], p[1], p[2]))
		else:
			placements.append(item)
	if not planters.is_empty():
		planter.install(root, planters, furniture)
	var lights = PackedVector3Array()
	for entry in placements:
		if entry.kind == "street_lamp":
			var p = entry.position
			lights.append(Vector3(p[0], p[1] + 5.76, p[2]))
	root.set_meta("fixture_positions", lights)
	furniture.apply(root, placements)
