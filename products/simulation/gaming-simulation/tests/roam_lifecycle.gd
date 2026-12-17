extends SceneTree
var game
var frames = 0
var checks = 0
var failures = []


func _initialize():
	call_deferred("start")


func start():
	game = load("res://free_roam/game.tscn").instantiate()
	root.add_child(game)
	physics_frame.connect(tick)


func check(test, msg):
	checks += 1
	if not test:
		failures.append(msg)


func tick():
	frames += 1
	if frames > 2500:
		printerr("Lifecycle timeout")
		quit(1)
	if not game.active or game.car.contacts < 3 or game.people.paths == 0:
		return
	physics_frame.disconnect(tick)
	for i in game.WEATHERS.size():
		game.set_weather(i)
		check(game.weather == i, "weather selection")
		game.fx.step(game.car, i, 1. / 60., game.preset)
		check(game.fx.snow.visible == (i == 7), "snow isolated to snow preset")
		check(game.fx.rain.visible == (i in [4, 5, 8, 10]), "rain isolated to wet presets")
		game.interior.step(game.car, .2, i)
		check(game.interior.windscreen.visible == game.fx.rain.visible, "wiper state")
		if i == 10:
			check(game.car.grip < 1. and game.car.lamps_on, "wet dusk")
			check(game.interior.pivots[0].rotation.z < -.1, "wiper motion")
	if game.liberty:
		check(game.roads.lanes[game.liberty.APPROACH].street == "South Main Street", "approach")
		check(game.roads.approaches[2137].setback >= 14.65, "Liberty crosswalk clearance")
		check(game.roads.approaches[1857].setback >= 14.65, "Washington crosswalk clearance")
		check(not game.interior.rear_camera.environment.ssr_enabled, "mirror SSR excluded")
		check(game.interior.rear_camera.environment != game.environment, "separate mirror environment")
		game.liberty.lights(game)
		var id = "62486064"
		for tick in 38:
			game.roads.elapsed = tick
			game.liberty.lights(game)
			var color = game.roads.signal_materials[game.roads.light(id,Vector3.FORWARD)]
			check(game.liberty.main_lens.material_override == color, "Main phase")
	game.set_weather(4)
	check(game.car.grip < 1 and game.car.lamps_on, "rain handling and lighting")
	for i in 5:
		game.set_graphics(i)
		check(game.preset == i, "graphics preset")
	for i in 5:
		game.cycle_camera()
		game.camera_update(.1)
		check(game.eye.current, "camera must remain active")
	# Exercise the same focus handler as a real player, while isolating saves.
	game.player_session = true
	root.focus_exited.emit()
	game.player_session = false
	check(paused and game.menu.visible, "focus loss pauses the game")
	game.set_pause(false)
	check(not paused and not game.menu.visible, "resume")
	game.camera_mode = 0
	game.look_yaw = 0.
	var chase = InputEventMouseMotion.new()
	chase.button_mask = MOUSE_BUTTON_MASK_LEFT
	chase.relative = Vector2(20, 0)
	root.push_input(chase, true)
	check(game.look_yaw < 0, "chase mouse look")
	game.camera_mode = 2
	var pad = InputEventJoypadButton.new()
	pad.button_index = JOY_BUTTON_Y
	pad.pressed = true
	root.push_input(pad, true)
	check(game.camera_mode == 3, "controller camera input")
	var before = game.orbit
	var drag = InputEventMouseMotion.new()
	drag.button_mask = MOUSE_BUTTON_MASK_LEFT
	drag.relative = Vector2(15, 0)
	root.push_input(drag, true)
	check(game.orbit < before, "mouse orbit")
	game.set_pause(true)
	root.push_input(drag, true)
	check(is_equal_approx(game.orbit, before - .12), "pause blocks mouse orbit")
	game.restore_defaults()
	check(
		(
			game.preset == game.preferences.effective_graphics()
			and game.camera_mode == 0
			and game.weather == 0
		),
		"restore defaults"
	)
	game.set_pause(false)
	game.sound.step(true, true)
	check(game.sound.tracks.horn.playing, "horn")
	game.sound.step(false, false)
	check(not game.sound.tracks.horn.playing, "release horn")
	for kind in ["suv", "pickup", "sedan-detail"]:
		game.car.setup(game.directory, kind)
		check(game.car.wheels.size() == 4 and game.car.radius > .3, "articulated wheels")
	game.reset_to(game.current_lane)
	check(game.car.freeze and game.car.linear_velocity == Vector3.ZERO, "reset")
	var nav = game.people.map
	var reachable = 0
	for origin in game.people.regions:
		var region = game.people.regions[origin]
		var mesh = region.navigation_mesh
		if mesh.get_polygon_count() < 3:
			continue
		var vertices = mesh.vertices
		var a = region.to_global(vertices[mesh.get_polygon(0)[0]])
		var b = region.to_global(vertices[mesh.get_polygon(0)[1]])
		var path = NavigationServer3D.map_get_path(nav, a, b, true)
		if not path.is_empty() and path[-1].distance_to(b) < 1.:
			reachable += 1
	check(reachable > 0, "resident Recast routes")
	print("ROAM_LIFECYCLE ", checks, " checks, failures=", failures)
	game.shutdown(0 if failures.is_empty() else 1)
