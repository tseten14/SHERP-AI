extends RefCounted
# Editor-time only. Keep the exact imported wall and its collision. New trim is
# grouped into short street sections so it can disappear before the next block.
const GLASS = preload("res://ann_arbor/facade_glass.gdshader")
const STYLES = [&"red", &"cream", &"office", &"storefront", &"cafe", &"bank"]
const DISTANCE = 86.0
var details: Dictionary = {}
var source: Dictionary = {}
var block = BoxMesh.new()
var interiors: Texture2D


func _init(directory: String, packed_texture: Callable):
	# Pack the same 4 x 4 interior atlas used to create the original wall art.
	# Each near/far mesh references this one mipmapped texture inside the PCK.
	var atlas = (
		ProjectSettings
		. globalize_path("res://../../../apps/web/public/realworld/window-interiors.webp")
		. simplify_path()
	)
	var image = Image.load_from_file(atlas)
	if image != null and not image.is_empty():
		image.resize(1024, 1024, Image.INTERPOLATE_LANCZOS)
		interiors = packed_texture.call(ImageTexture.create_from_image(image))
	var cache = directory.path_join("facade-detail.json")
	if FileAccess.file_exists(cache):
		var entries = JSON.parse_string(FileAccess.get_file_as_string(cache))
		if entries is Dictionary:
			details = entries
	source = (
		JSON
		. parse_string(FileAccess.get_file_as_string(directory.path_join("world-build.json")))
		. chunks
	)
	var material = StandardMaterial3D.new()
	material.vertex_color_use_as_albedo = true
	material.vertex_color_is_srgb = true
	material.roughness = .72
	block.material = material


func glaze(root: Node3D) -> bool:
	if not interiors:
		push_error("Could not pack the local room atlas")
		return false
	# Optimized GLBs use one named mesh per finish. Skip the already glazed
	# far-view children when adding the near-view relief.
	for node in root.find_children("*", "MeshInstance3D", true, false):
		var style = STYLES.find(node.name)
		if style < 0:
			continue
		var finish = node.mesh.surface_get_material(0)
		if finish is ShaderMaterial and finish.shader == GLASS:
			continue
		if not finish is BaseMaterial3D or finish.albedo_texture == null:
			push_error("Missing facade texture for %s/%s" % [root.name, node.name])
			return false
		var glass = ShaderMaterial.new()
		glass.shader = GLASS
		glass.set_shader_parameter("wall", finish.albedo_texture)
		glass.set_shader_parameter("rooms", interiors)
		glass.set_shader_parameter("style", style)
		node.mesh.surface_set_material(0, glass)
	return true


func apply(root: Node3D, key: String) -> bool:
	if not key in details or details[key].sha256 != source[key].sha256:
		push_error("Regenerate facade-detail.json from the current city before packing " + key)
		return false
	if not glaze(root):
		return false
	var groups = {}
	for box in details[key].boxes:
		var section = Vector2i(floori(box[0] / 54.), floori(-box[2] / 54.))
		if not groups.has(section):
			groups[section] = []
		groups[section].append(box)
	for section in groups:
		install(root, groups[section])
	return true


func install(root: Node3D, boxes: Array):
	var transforms = MultiMesh.new()
	transforms.transform_format = MultiMesh.TRANSFORM_3D
	transforms.use_colors = true
	transforms.mesh = block
	transforms.instance_count = boxes.size()
	for i in boxes.size():
		var p = boxes[i]
		var basis = Basis(Vector3.UP, p[3]) * Basis.from_scale(Vector3(p[4], p[5], p[6]))
		transforms.set_instance_transform(i, Transform3D(basis, Vector3(p[0], p[1], p[2])))
		transforms.set_instance_color(i, Color(p[7]))
	var trim = MultiMeshInstance3D.new()
	trim.name = "FacadeRelief"
	trim.multimesh = transforms
	trim.visibility_range_end = DISTANCE
	trim.visibility_range_end_margin = 4.0
	trim.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	root.add_child(trim, true)
	trim.owner = root
