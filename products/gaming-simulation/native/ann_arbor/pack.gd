extends SceneTree
const Store = preload("res://world/store.gd")
const CityPack = preload("res://ann_arbor/city_pack.gd")
const LOD_DISTANCE = 110.0
var baked_textures = {}
var root_dir = Store.root_path().path_join("ann-arbor")
var output = root_dir.path_join("native/staging")
var files = {}

func _initialize():
	call_deferred("pack")

func imported(path):
	var state = GLTFState.new()
	var doc = GLTFDocument.new()
	if doc.append_from_file(path, state, 8) != OK:
		return null
	return doc.generate_scene(state)

func packed_texture(texture):
	if texture == null:
		return null
	if texture.resource_path.begins_with(CityPack.PREFIX+"textures/"):
		return texture
	var img = texture.get_image()
	if img == null:
		return null
	var hash_context = HashingContext.new()
	hash_context.start(HashingContext.HASH_SHA256)
	hash_context.update(img.get_data())
	var key = hash_context.finish().hex_encode()
	if baked_textures.has(key):
		return baked_textures[key]
	if img.is_compressed() and img.decompress() != OK:
		return null
	img.convert(Image.FORMAT_RGBA8)
	img.generate_mipmaps()
	if img.compress(Image.COMPRESS_S3TC) != OK:
		return null
	var path = output.path_join("textures").path_join(key+".res")
	var packed = ImageTexture.create_from_image(img)
	if ResourceSaver.save(packed,path,ResourceSaver.FLAG_CHANGE_PATH) != OK:
		return null
	register_resource(packed,"textures/"+key+".res")
	baked_textures[key] = packed
	return packed

# Use virtual project paths so Godot serializes actual external references.
func register_resource(resource, filename):
	resource.take_over_path(CityPack.PREFIX + filename)
	files[filename] = output.path_join(filename)

func publish(catalog):
	var directory = root_dir.path_join("native")
	var temporary = directory.path_join("city-%d.partial" % OS.get_process_id())
	var packer = PCKPacker.new()
	if packer.pck_start(temporary) != OK: return false
	for key in catalog.chunks:
		for suffix in [".scn","-far.scn"]:
			var name = key + suffix
			files[name] = output.path_join(name)
	files["sky.res"] = output.path_join("sky.res")
	for name in files:
		if packer.add_file(CityPack.PREFIX + name, files[name]) != OK: return false
	if packer.flush() != OK: return false
	var name = "city-"+FileAccess.get_sha256(temporary)+".pck"
	if DirAccess.rename_absolute(temporary,directory.path_join(name)) != OK: return false
	for key in catalog.chunks:
		var navigation = "navigation/"+key+".json"
		catalog.chunks[key].navigation = navigation if FileAccess.file_exists(root_dir.path_join(navigation)) else null
		catalog.chunks[key].near = CityPack.PREFIX + key + ".scn"
		catalog.chunks[key].far = CityPack.PREFIX + key + "-far.scn"
	catalog.cityPack = name
	var next_manifest = root_dir.path_join("world-%d.partial" % OS.get_process_id())
	var file = FileAccess.open(next_manifest,FileAccess.WRITE)
	if file == null: return false
	file.store_string(JSON.stringify(catalog))
	file.close()
	return DirAccess.rename_absolute(next_manifest,root_dir.path_join("world.json")) == OK

func bake_materials(mesh):
	for surface in mesh.get_surface_count():
		var material = mesh.surface_get_material(surface)
		if not material is BaseMaterial3D: continue
		material.texture_filter = BaseMaterial3D.TEXTURE_FILTER_LINEAR_WITH_MIPMAPS_ANISOTROPIC
		if material.albedo_texture != null and material.albedo_texture.get_width() < 64:
			material.texture_filter = BaseMaterial3D.TEXTURE_FILTER_NEAREST
		for slot in ["albedo_texture","normal_texture","roughness_texture","metallic_texture","ao_texture"]:
			if material.get(slot) == null: continue
			var texture = packed_texture(material.get(slot))
			if texture == null: return false
			material.set(slot,texture)
	return true

func attach_collision(node, scene):
	var shape = node.mesh.create_trimesh_shape()
	if shape == null: return false
	shape.backface_collision = true
	var body = StaticBody3D.new()
	node.add_child(body)
	body.owner = scene
	var collider = CollisionShape3D.new()
	collider.shape = shape
	body.add_child(collider)
	collider.owner = scene
	return true

func prepare_meshes(scene, near_view):
	for mesh in scene.find_children("*", "MeshInstance3D", true, false):
		var marking = mesh.name in ["paint","crosswalk","lane_dash"]
		if marking:
			mesh.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		if near_view:
			mesh.visibility_range_end = LOD_DISTANCE
		else:
			mesh.visibility_range_begin = LOD_DISTANCE
		if not bake_materials(mesh.mesh): return false
		if near_view and not marking and mesh.name not in ["lawn","tree_well"] and not str(mesh.name).begins_with("canopy"):
			if not attach_collision(mesh, scene): return false
	return true

# Save each shared mesh once. The cells retain only the resource path and transforms.
func bake_asset(path, kind):
	var scene = imported(path)
	if scene == null: return []
	var parts = []
	for node in scene.find_children("*", "MeshInstance3D", true, false):
		var transform = node.transform
		var parent = node.get_parent()
		while parent != scene:
			if parent is Node3D: transform = parent.transform * transform
			parent = parent.get_parent()
		var mesh = node.mesh
		var target = output.path_join("street-art/%s-%d.res" % [kind,parts.size()])
		if not bake_materials(mesh) or ResourceSaver.save(mesh,target,ResourceSaver.FLAG_CHANGE_PATH | ResourceSaver.FLAG_COMPRESS) != OK:
			scene.free()
			return []
		register_resource(mesh,"street-art/"+target.get_file())
		parts.append({"mesh":mesh,"transform":transform})
	scene.free()
	return parts

func pack():
	var catalog = JSON.parse_string(FileAccess.get_file_as_string(root_dir.path_join("world-build.json")))
	DirAccess.make_dir_recursive_absolute(output.path_join("textures"))
	var trees = JSON.parse_string(FileAccess.get_file_as_string(root_dir.path_join("trees.json")))
	var frontages = JSON.parse_string(FileAccess.get_file_as_string(root_dir.path_join("frontages.json")))
	var props = JSON.parse_string(FileAccess.get_file_as_string(root_dir.path_join("furniture.json")))
	var signs = JSON.parse_string(FileAccess.get_file_as_string(root_dir.path_join("shop-signs.json")))
	DirAccess.make_dir_recursive_absolute(output.path_join("street-art"))
	var shared = ProjectSettings.globalize_path("res://../../../apps/web/public/realworld").simplify_path()
	var studio = shared.path_join("studio")
	var manifest = JSON.parse_string(FileAccess.get_file_as_string(studio.path_join("manifest.json")))
	var assets = {"tree":bake_asset(root_dir.path_join("art/street-pass/street-tree.glb"),"tree")}
	assets["tree_mid"]=bake_asset(root_dir.path_join("art/street-pass/street-tree-mid.glb"),"tree_mid")
	for kind in ["bench","waste_basket","fire_hydrant","parking_meter","street_lamp"]:
		assets[kind] = bake_asset(studio.path_join(manifest.assets[kind].file),kind)
	for kind in ["sedan","hatchback"]:
		assets[kind] = bake_asset(root_dir.path_join("art/street-pass/%s.glb" % kind),kind)
	for kind in assets:
		if assets[kind].is_empty():
			push_error("Missing street art: "+kind)
			quit(1)
			return
	var imported_cabinet = imported(root_dir.path_join("props/cabinet.glb"))
	var cabinet_mesh = imported_cabinet.find_children("*","MeshInstance3D",true,false)[0].mesh
	var furniture = preload("res://ann_arbor/furniture.gd").new(cabinet_mesh, assets)
	imported_cabinet.free()
	var masts = preload("res://ann_arbor/signal_masts.gd").new()
	for key in catalog.chunks:
		var base = root_dir.path_join("optimized").path_join(key)
		var near_view = imported(base+".glb")
		var far_view = imported(base+"-far.glb")
		if near_view == null or far_view == null or not prepare_meshes(near_view,true) or not prepare_meshes(far_view,false):
			push_error("Invalid mesh or texture in "+key)
			quit(1)
			return
		furniture.replace_canopies(near_view,trees.get(key,[]),true)
		furniture.replace_canopies(far_view,trees.get(key,[]),false)
		var distant = PackedScene.new()
		if distant.pack(far_view) != OK or ResourceSaver.save(distant,output.path_join(key+"-far.scn"),ResourceSaver.FLAG_COMPRESS) != OK:
			quit(1)
			return
		far_view.name = "DistantGeometry"
		near_view.add_child(far_view)
		far_view.owner = near_view
		for child in far_view.find_children("*","",true,false):
			child.owner = near_view
		var road_detail = root_dir.path_join("road-detail").path_join(key+".glb")
		if FileAccess.file_exists(road_detail):
			var markings = imported(road_detail)
			if markings==null:
				quit(1)
				return
			near_view.add_child(markings)
			markings.owner=near_view
			for child in markings.find_children("*","",true,false):
				child.owner=near_view
				if child is MeshInstance3D:
					child.visibility_range_end=110
					if child.name=="curb" and not attach_collision(child, near_view):
						quit(1)
						return
					if child.name=="approach":child.cast_shadow=GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
		masts.apply(near_view,props.get(key,[]),furniture)
		furniture.apply(near_view,props.get(key,[]))
		furniture.add_frontages(near_view,frontages.get(key,[]))
		furniture.add_signs(near_view,signs.get(key,[]))
		var packed = PackedScene.new()
		if packed.pack(near_view) != OK or ResourceSaver.save(packed,output.path_join(key+".scn"),ResourceSaver.FLAG_COMPRESS) != OK:
			quit(1)
			return
		near_view.free()
	var panorama = Image.load_from_file(shared.path_join("daylight.hdr"))
	if panorama == null or ResourceSaver.save(ImageTexture.create_from_image(panorama),output.path_join("sky.res")) != OK:
		quit(1)
		return
	var inventory = FileAccess.open(output.path_join("textures.json"),FileAccess.WRITE)
	inventory.store_string(JSON.stringify(baked_textures.keys()))
	if not publish(catalog):
		push_error("Could not publish native city pack")
		quit(1)
		return
	print("Packed ",catalog.chunks.size()," geographic cells with ",baked_textures.size()," unique textures")
	quit()
