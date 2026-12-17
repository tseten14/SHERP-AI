extends Node3D

# A private, optional visual patch for one version of the local Ann Arbor pack.
# See docs/munger-block.md. Neither the .pck nor the physics bodies are edited.
const PACK = "city-85e33044c8a620de3f899f8b89bc35925bb53539ec22eca83dd14c7c9b7de6e2.pck"
const FILE = "prototypes/munger-v1.scn"
const CELL = "res://sherpai_ann_arbor/-1_-3"
const SURFACES = ["Elevation_red", "roof"]
var block: Node3D
var active: Node3D


func setup(game):
	if "--original-munger" in OS.get_cmdline_user_args() or game.manifest.get("cityPack") != PACK:
		return
	var path = game.data_dir.get_base_dir().path_join(FILE)
	if not ResourceLoader.exists(path):
		return
	var packed = ResourceLoader.load(path, "PackedScene")
	if not packed is PackedScene:
		return
	block = packed.instantiate()
	if not block or block.get_meta("city_pack", "") != PACK:
		if block:
			block.free()
		return
	# Headless baking cannot retain MultiMesh GPU buffers. Upload the prepared
	# transforms once during setup, before the first streaming frame.
	var trees = block.get_node_or_null("ThompsonLindens")
	if not trees or not trees.has_meta("placements") or not trees.has_meta("tints"):
		block.free()
		return
	var placements = trees.get_meta("placements")
	var tints = trees.get_meta("tints")
	for i in placements.size():
		trees.multimesh.set_instance_transform(i, placements[i])
		trees.multimesh.set_instance_color(i, tints[i])
	hide()
	add_child(block)
	game.child_entered_tree.connect(_attach)
	for chunk in game.resident.values():
		_attach(chunk)


func _attach(chunk: Node):
	if chunk.scene_file_path not in [CELL + ".scn", CELL + "-far.scn"]:
		return
	var targets = []
	for prefix in ["", "DistantGeometry/"] if chunk.has_node("DistantGeometry") else [""]:
		for surface in SURFACES:
			var target = chunk.get_node_or_null(prefix + surface)
			if not target is MeshInstance3D or not block.has_meta(surface):
				return
			targets.append(target)
	for target in targets:
		# Only the index buffers differ. Retain the pack's per-LOD materials.
		var material = target.get_active_material(0)
		target.mesh = block.get_meta(str(target.name))
		target.set_surface_override_material(0, material)
	active = chunk
	chunk.tree_exiting.connect(_leave.bind(chunk), CONNECT_ONE_SHOT)
	show()


func _leave(chunk):
	if active == chunk:
		active = null
		hide()
