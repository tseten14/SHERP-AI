extends SceneTree

# Reload the actual disk pack in a separate headless process. No local graphics
# preferences, camera movement or raster back end are required by these checks.
const Store = preload("res://world/store.gd")
const City = preload("res://ann_arbor/city_pack.gd")
const Facade = preload("res://ann_arbor/facade_detail.gd")
var checked = {}
var failures = []
var fixtures = 0
var roads = 0
var walls = 0
var crowns = 0
var architecture = 0
var ornaments = 0
var bank_shells = 0
var families = {}
var finishes = {}


func _initialize():
	call_deferred("run")


func verify_map(material, slot):
	var texture = material.get_shader_parameter(slot)
	if not texture is Texture2D or not texture.resource_path.begins_with(City.PREFIX):
		failures.append("Missing local " + slot)
		return
	if checked.has(texture.resource_path):
		return
	var image = texture.get_image()
	if not image or not image.has_mipmaps() or not image.is_compressed():
		failures.append("Missing compressed mip chain for " + slot)
	checked[texture.resource_path] = true


func uses(material, shader):
	return (
		material is ShaderMaterial
		and material.shader
		and material.shader.resource_path.get_file() == shader
	)


func inspect(scene, needs_mask):
	for node in scene.find_children("*", "MeshInstance3D", true, false):
		var material = node.get_active_material(0)
		var style = Facade.STYLES.find(node.name)
		if node.name == "ground":
			if not uses(material, "streetscape.gdshader"):
				failures.append("Terrain shader missing")
			else:
				verify_map(material, "finish")
		elif node.name == "asphalt":
			roads += 1
			if not uses(material, "pavement.gdshader"):
				failures.append("Missing pavement shader")
				continue
			for slot in ["normal_detail", "rough_map", "fractures", "weathering", "surface_color"]:
				verify_map(material, slot)
			if needs_mask:
				verify_map(material, "distress")
			var required = Mesh.ARRAY_FORMAT_NORMAL | Mesh.ARRAY_FORMAT_TANGENT
			if (node.mesh.surface_get_format(0) & required) != required:
				failures.append("Asphalt tangent frame")
		elif node.name in ["slate", "elevation"] or str(node.name).begins_with("Elevation_"):
			architecture += 1
			if node.name == "Elevation_FirstNational":
				var faces = node.mesh.surface_get_arrays(0)
				var heights = {}
				for j in faces[Mesh.ARRAY_VERTEX].size():
					if faces[Mesh.ARRAY_NORMAL][j].y > .99:
						heights[roundi(faces[Mesh.ARRAY_VERTEX][j].y * 10)] = true
				if heights.size() != 3:
					failures.append("First National tower and rear wings")
				bank_shells += 1
			if not uses(material, "city_walls.gdshader"):
				failures.append("Missing building finish")
				continue
			for slot in ["brick", "ashlar", "panel", "siding", "shingles", "rooms"]:
				verify_map(material, slot)
			var attr = node.mesh.surface_get_arrays(0)[Mesh.ARRAY_TEX_UV2]
			if not attr or attr.size() % 3 != 0:
				failures.append("Missing per-triangle facade codes")
				continue
			for k in range(0, attr.size(), 3):
				if attr[k] != attr[k + 1] or attr[k] != attr[k + 2] or not attr[k].is_finite():
					failures.append("Mixed elevations in one triangle")
					break
				families[(int(attr[k].y) >> 8) & 15] = true
				finishes[int(attr[k].x)] = true
		elif style >= 0:
			walls += 1
			if (
				not uses(material, "facade_glass.gdshader")
				or material.get_shader_parameter("style") != style
			):
				failures.append("Wall style " + str(node.name))
				continue
			verify_map(material, "wall")
			verify_map(material, "rooms")
	var anchors = Array(scene.get_meta("fixture_positions", PackedVector3Array()))
	for node in scene.find_children("*", "MultiMeshInstance3D", true, false):
		if str(node.name).begins_with("Landmark_") and node.name != "Landmark_fascia":
			ornaments += node.multimesh.instance_count
		var batch = node.multimesh
		var mesh = batch.mesh
		for surface in mesh.get_surface_count():
			var material = mesh.surface_get_material(surface)
			if uses(material, "leaves.gdshader"):
				verify_map(material, "leaves")
				crowns += batch.instance_count
			elif uses(material, "lamp.gdshader"):
				# Headless Godot exposes the serialized 3x4 transform rows in the
				# multimesh buffer. Each row ends with one translation component.
				var buf = batch.buffer
				var stride = 12 + 4 * (int(batch.use_colors) + int(batch.use_custom_data))
				for i in batch.instance_count:
					var start = i * stride
					var lamp = Vector3(buf[start + 3], buf[start + 7] + 5.76, buf[start + 11])
					var match_index = anchors.find_custom(
						func(p): return p.distance_to(lamp) < .001
					)
					if match_index == -1:
						failures.append("Fixture missing its light")
					else:
						anchors.remove_at(match_index)
						fixtures += 1
	if not anchors.is_empty():
		failures.append("Light missing its fixture")


func run():
	var directory = Store.root_path().path_join("ann-arbor")
	var world = JSON.parse_string(FileAccess.get_file_as_string(directory.path_join("world.json")))
	var layers = {}
	var pilot = directory.path_join("street-finish/cells.json")
	if FileAccess.file_exists(pilot):
		layers = JSON.parse_string(FileAccess.get_file_as_string(pilot))
	if not world or not City.mount(directory, world):
		quit(1)
		return
	for key in world.chunks:
		for suffix in [".scn", "-far.scn"]:
			var scene = load(City.asset(directory, world, key + suffix))
			if not scene:
				failures.append("Missing cell " + key + suffix)
				continue
			var tile = scene.instantiate()
			var ground = tile.find_child("ground", true, false)
			if not ground or (suffix == ".scn" and not ground.find_child("*", true, false)):
				failures.append("Missing terrain or collision " + key + suffix)
			inspect(tile, layers.get(key, {"surface": true}).surface)
			tile.free()
	if min(min(roads, walls), min(crowns, fixtures)) == 0:
		failures.append("Expected streets, walls, trees and lamps")
	if (
		world.chunks.size() > 3000
		and (
			architecture < 1000
			or families.size() < 12
			or finishes.size() < 100
			or ornaments < 1000
			or bank_shells != 2
		)
	):
		failures.append("Incomplete city architecture or landmark relief")
	print(
		"FINISH_PACK ",
		JSON.stringify(
			{
				"cells": world.chunks.size(),
				"ornaments": ornaments,
				"bank_shells": bank_shells,
				"wall_batches": architecture,
				"families": families.size(),
				"finishes": finishes.size(),
				"roads": roads,
				"walls": walls,
				"crowns": crowns,
				"lamps": fixtures,
				"textures": checked.size(),
				"failures": failures.slice(0, 5)
			}
		)
	)
	quit(int(not failures.is_empty()))
