extends RefCounted
# Keep one shared mesh and mip chain per character, including on repeat visits.
const CLOTH = preload("res://free_roam/people.gdshader")
const ORIGINAL = ["walker", "hiker", "pedestrian"]
# Coat, trousers, complexion, height, breadth, stride scale, eyewear.
# Two specialist uniforms retain their source colours.
const OUTFITS = [
	["39485c", "907658", "b97753", 1.02, .92, 1.01, "Shades"],
	["b74728", "323741", "cf9273", .985, .95, .98, ""],
	["66313c", "354260", "86553b", 1.025, .925, 1.02, "Frames"],
	["566045", "343032", "d59977", .98, .98, .99, ""],
	["236d77", "504842", "975f40", 1.035, .995, 1.03, "Frames"],
	["8d877f", "2e343a", "c68d6c", .955, .915, .97, ""],
	["8d4028", "252e40", "824d34", 1.045, .955, 1.03, "Frames"],
	["99651f", "333432", "e0ad89", .955, .905, .96, "Shades"],
	["293b60", "726854", "dc9e7d", .99, .95, .985, ""],
	["ffffff", "ffffff", "ffffff", 1.01, .96, 1.01, ""],
	["4a6251", "2e3537", "72432f", 1., .94, 1.0, ""],
	["315647", "303846", "af7458", 1.04, .97, 1.035, "Shades"],
	["2c4944", "514841", "a8694c", .965, .89, .975, ""],
	["70394e", "454142", "bf805f", 1.02, .91, 1.015, ""],
	["ffffff", "ffffff", "ffffff", .975, .95, .985, ""],
	["775b3f", "34333a", "dba07c", 1.01, .94, 1.0, ""],
]
const HAIR = [
	"403029",
	"613625",
	"271a18",
	"66544a",
	"271815",
	"46302c",
	"1c1411",
	"8c623c",
	"70432c",
	"281912",
	"281713",
	"484646",
	"48372c",
	"542a1c",
	"2c1c16",
	"695649"
]
const BEARD = {0: .52, 2: .72, 5: .9, 6: .68, 11: .75, 15: .45}
var scenes = []


func _init(directory: String):
	for role in ORIGINAL:
		scenes.append(load(directory.path_join(role + ".scn")))


func create(index: int) -> Node3D:
	var slot = index % ORIGINAL.size()
	var scene: PackedScene = scenes[slot]
	if index in [9, 14] and scene.has_meta("alternate"):
		scene = scene.get_meta("alternate")
	var rig: Node3D = scene.instantiate()
	if not rig.has_meta("costume"):
		return rig  # Legacy pilot meshes do not carry tailoring coordinates.
	var look = OUTFITS[index]
	rig.scale = Vector3(look[4], look[3], look[5])
	var meshes = rig.find_children("*", "MeshInstance3D", true, false)
	var body: MeshInstance3D = meshes.filter(func(n): return n.skin != null)[0]
	var source: StandardMaterial3D = body.mesh.surface_get_material(0)
	var cloth = ShaderMaterial.new()
	cloth.shader = CLOTH
	cloth.set_shader_parameter("color_map", source.albedo_texture)
	cloth.set_shader_parameter("normal_map", source.normal_texture)
	cloth.set_shader_parameter("surface_map", source.roughness_texture)
	cloth.set_shader_parameter("cut", slot if rig.get_meta("costume") in ORIGINAL else 3)
	cloth.set_shader_parameter("jacket", Color(look[0]))
	cloth.set_shader_parameter("trousers", Color(look[1]))
	cloth.set_shader_parameter("complexion", Color(look[2]))
	cloth.set_shader_parameter("hair", Color(HAIR[index]))
	cloth.set_shader_parameter("stubble", BEARD.get(index, 0.))
	body.material_override = cloth
	body.lod_bias = 1.55
	if look[6] != "":
		var pair = rig.find_child(look[6], true, false)
		if pair:
			pair.show()
	if index in [5, 10, 11]:
		var cap = rig.find_child("KnitCap", true, false)
		if cap:
			cap.show()
	return rig
