extends SceneTree

func _initialize():
	call_deferred("run")

func run():
	var terrain = Terrain3D.new()
	root.add_child(terrain)
	terrain.region_size = Terrain3D.SIZE_64
	var heights = Image.create_empty(64, 64, false, Image.FORMAT_RF)
	for x in 64:
		for z in 64:
			heights.set_pixel(x, z, Color(0.5 + 0.4 * sin(x * 0.1) * cos(z * 0.1), 0, 0))
	terrain.data.import_images([heights, null, null], Vector3.ZERO, 0, 8)
	var camera = Camera3D.new()
	root.add_child(camera)
	camera.position = Vector3(32, 25, 58)
	camera.look_at(Vector3(32, 2, 32))
	var light = DirectionalLight3D.new()
	root.add_child(light)
	light.rotation_degrees.x = -60
	for frame in 20:
		await process_frame
	await RenderingServer.frame_post_draw
	var image = root.get_texture().get_image()
	var height = terrain.data.get_height(Vector3(32, 0, 32))
	print("Terrain height at center ", height)
	if not is_finite(height) or image.is_empty():
		quit(1)
	else:
		quit(image.save_png(OS.get_environment("GAMING_TERRAIN_PNG")))
