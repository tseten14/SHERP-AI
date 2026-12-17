extends SceneTree

# Use the same camera rig, lens, lane and time of day in both installed projects.
var game
var out

func _initialize():
	AudioServer.set_bus_mute(0, true)
	call_deferred("review")

func review():
	var args = OS.get_cmdline_user_args()
	if not RenderingServer.render_loop_enabled:
		root.unfocusable = true
		root.mode = Window.MODE_MINIMIZED
	out = args[0]
	root.content_scale_size = Vector2i(1920, 1080)
	root.content_scale_mode = Window.CONTENT_SCALE_MODE_VIEWPORT
	root.content_scale_aspect = Window.CONTENT_SCALE_ASPECT_KEEP
	game = load("res://free_roam/game.tscn").instantiate()
	root.add_child(game)
	if not AudioServer.is_bus_mute(0):
		push_error("Test audio unexpectedly enabled")
		game.shutdown(1)
		return
	print("QA master muted")
	game.set_graphics(4)
	root.scaling_3d_scale = 1.
	game.reset_to(2138)
	for frame in 2400:
		await physics_frame
		if not RenderingServer.render_loop_enabled:
			RenderingServer.force_draw(false)
		if game.playable_reported and game.resident.size() >= 24 and game.wheel_ticks > 140:
			break
	if not game.active or game.player_session:
		game.shutdown(1)
		return
	game.car.freeze = true
	game.set_process(false)
	game.set_physics_process(false)
	paused = true
	game.hud.hide()
	game.map_panel.hide()
	game.credits.hide()
	print("POSE ",game.car.transform," agents ",game.people.agents.size())
	for state in ([0,8,3,9,10] if game.WEATHERS.size() > 10 else [0,8,3,9]):
		game.set_weather(state)
		if game.WEATHERS.size() > 10:
			game.liberty.update(game)
			game.liberty.lights(game)
			print("PROBES ",game.liberty.probes.keys())
			game.interior.phase = .23
		for mode in [2,0,5]:
			game.camera_mode = mode if mode != 5 else 0
			game.camera_snap = true
			game.camera_update(0.)
			game.interior.mirror_age = -100
			game.camera_update(0.)
			if mode == 5:
				game.eye.position = Vector3(-461.764,17.62,-199.695)
				game.eye.rotation = Vector3(.209,.689,0.)
				game.eye.fov = 59.
			game.environment.glow_enabled = state != 0
			for tick in 36:
				await process_frame
				RenderingServer.force_draw(false)
			var file = "%d-%d.jpg" % [state,mode]
			print(file," ", game.eye.transform)
			if root.get_texture().get_image().save_jpg(out.path_join(file),.97) != OK:
				game.shutdown(1)
				return
	game.shutdown(0)
