extends "res://ann_arbor/pack.gd"

# Preserve the validated cell payloads byte-for-byte. Liberty resources live
# alongside them in the same content-addressed pack, mounted only for Free Roam.
func _initialize():
	call_deferred("build_liberty")


func build_liberty():
	if FileAccess.file_exists(root_dir.get_base_dir().path_join(".installed")):
		quit(1)
		return
	var catalog = JSON.parse_string(FileAccess.get_file_as_string(root_dir.path_join("world.json")))
	var roam_path = root_dir.path_join("free-roam.json")
	var roam = JSON.parse_string(FileAccess.get_file_as_string(roam_path))
	var build = root_dir.path_join("city-build")
	var groups = JSON.parse_string(FileAccess.get_file_as_string(build.path_join("fronts.json")))
	if roam.cityPack != catalog.cityPack or groups.keys() != ["-3_1"]:
		push_error("Expected matching catalogs and the Main and Liberty storefronts")
		quit(1)
		return
	var scene = Node3D.new()
	scene.name = "Liberty"
	var relief = preload("res://ann_arbor/city_landmarks.gd").new(root_dir)
	relief.add_batches(scene, groups["-3_1"])
	var light = Image.load_from_file(build.path_join("horizon.png"))
	if light == null or light.get_size() != Vector2i(192, 800):
		quit(1)
		return
	light.generate_mipmaps()
	scene.set_meta("horizon", ImageTexture.create_from_image(light))
	var packed = PackedScene.new()
	var target = output.path_join("liberty.scn")
	if packed.pack(scene) != OK or ResourceSaver.save(packed, target, ResourceSaver.FLAG_COMPRESS) != OK:
		quit(1)
		return
	scene.free()
	files["liberty.scn"] = target
	for folder in ["textures", "street-art", "trees"]:
		for name in DirAccess.get_files_at(output.path_join(folder)):
			if name.ends_with(".res"):
				var relative = folder.path_join(name)
				files[relative] = output.path_join(relative)
	if not publish(catalog):
		push_error("Private pack build failed")
		quit(1)
		return
	roam.cityPack = catalog.cityPack
	var temp = roam_path + ".tmp"
	var file = FileAccess.open(temp, FileAccess.WRITE)
	file.store_string(JSON.stringify(roam))
	file.close()
	print("Liberty ", catalog.cityPack, " files ", files.size())
	quit(0 if DirAccess.rename_absolute(temp, roam_path) == OK else 1)
