extends SceneTree

func _initialize():
	call_deferred("build_regions")

func build_regions():
	var directory = OS.get_environment("SHERPAI_GAME_DATA").path_join("ann-arbor/terrain")
	var terrain = Terrain3D.new()
	root.add_child(terrain)
	terrain.region_size = Terrain3D.SIZE_256
	terrain.vertex_spacing = 4.0
	var bytes = FileAccess.get_file_as_bytes(directory.path_join("elevation.f32"))
	if bytes.size() != 512*512*4:
		quit(1)
		return
	var height_image = Image.create_from_data(512,512,false,Image.FORMAT_RF,bytes)
	terrain.data.import_images([height_image,null,null],Vector3.ZERO,0,1)
	var result = PackedFloat32Array()
	result.resize(512*512)
	var maximum_error = 0.0
	for z in 512:
		for x in 512:
			var value = terrain.data.get_height(Vector3(x*4,0,z*4))
			if not is_finite(value):
				push_error("Missing Terrain3D height")
				quit(1)
				return
			maximum_error = maxf(maximum_error,absf(value-height_image.get_pixel(x,z).r))
			result[z*512+x] = value
	if maximum_error > .05:
		push_error("Terrain import error: "+str(maximum_error))
		quit(1)
		return
	terrain.data.save_directory(directory)
	var output = FileAccess.open(directory.path_join("terrain3d.f32"),FileAccess.WRITE)
	output.store_buffer(result.to_byte_array())
	print("Terrain3D region round trip maximum height error: ",maximum_error)
	quit()
