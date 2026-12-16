extends SceneTree
# Exercise native and in-page menu coordinates without touching player saves.
# --disable-render-loop -- <private directory> also captures the Metal UI.
var game
var failures = []
var checks = 0
var capture = ""


func _initialize():
	AudioServer.set_bus_mute(0, true)
	call_deferred("run")


func check(value, message):
	checks += 1
	if not value:
		failures.append(message)


func row(title):
	for node in game.choices.get_children():
		if node is Button and node.text == title:
			return node
	return null


func click(button):
	for down in [true, false]:
		var event = InputEventMouseButton.new()
		event.button_index = MOUSE_BUTTON_LEFT
		event.pressed = down
		event.position = button.get_global_rect().get_center()
		root.push_input(event, true)


func key(code):
	for down in [true, false]:
		var event = InputEventKey.new()
		event.keycode = code
		event.pressed = down
		root.push_input(event, true)


func joy(button):
	for down in [true, false]:
		var pad = InputEventJoypadButton.new()
		pad.button_index = button
		pad.pressed = down
		root.push_input(pad, true)


func snapshot(name):
	for tick in 3:
		await process_frame
		if capture:
			RenderingServer.force_draw(false)
	var viewport = root.get_visible_rect()
	for node in game.choices.get_children():
		check(viewport.encloses(node.get_global_rect()), "clipped " + node.name + " in " + name)
	if capture:
		var path = capture.path_join(name + ".jpg")
		check(root.get_texture().get_image().save_jpg(path, .97) == OK, "capture " + name)


func run():
	if not RenderingServer.render_loop_enabled:
		root.unfocusable = true
		root.mode = Window.MODE_MINIMIZED
		if not OS.get_cmdline_user_args().is_empty():
			capture = OS.get_cmdline_user_args()[0]
	root.content_scale_mode = Window.CONTENT_SCALE_MODE_VIEWPORT
	root.content_scale_aspect = Window.CONTENT_SCALE_ASPECT_KEEP
	root.content_scale_size = Vector2i(1280, 720)
	game = load("res://free_roam/game.tscn").instantiate()
	root.add_child(game)
	if game.liberty:
		game.reset_to(game.liberty.APPROACH)
	for tick in 900:
		await physics_frame
		if capture:
			RenderingServer.force_draw(false)
		if game.active and game.car.contacts > 2 and game.wheel_ticks > 30:
			break
	check(game.active and not game.player_session and AudioServer.is_bus_mute(0), "muted QA")
	key(KEY_ESCAPE)
	check(paused and not game.hud.visible and not game.map_panel.visible, "hide game HUD")
	check(row("Resume driving").has_focus(), "initial focus")
	await snapshot("pause")
	key(KEY_DOWN)
	check(row("Vehicle").has_focus(), "directional navigation")
	var weather = game.weather
	click(row("Weather"))
	check(game.weather != weather and row("Weather").has_focus(), "advance weather and keep focus")
	click(row("Weather").get_child(1))
	check(game.weather == weather and row("Weather").has_focus(), "reverse weather")
	joy(JOY_BUTTON_A)
	check(game.weather != weather and row("Weather").has_focus(), "controller activation")
	click(row("Weather").get_child(1))
	click(row("Audio and controls"))
	await snapshot("controls")
	click(row("Vehicle"))
	check(game.preferences.volume.Vehicle == -6., "vehicle volume")
	click(row("Brake"))
	key(KEY_C)
	check(game.binding == "brake" and game.preferences.controls.brake == KEY_S, "reserved key")
	key(KEY_X)
	check(game.binding == "" and game.preferences.controls.brake == KEY_X, "remap brake")
	root.content_scale_size = Vector2i(660, 450)
	await snapshot("controls-small")
	click(row("Back"))
	await snapshot("pause-small")
	check(row("Audio and controls").has_focus(), "return from settings")
	joy(JOY_BUTTON_A)
	click(row("Brake"))
	joy(JOY_BUTTON_B)
	check(game.binding == "" and row("Brake").has_focus(), "controller cancels remap")
	joy(JOY_BUTTON_B)
	check(row("Audio and controls").has_focus(), "controller returns from settings")
	click(row("Resume driving"))
	check(not paused and game.hud.visible and game.map_panel.visible, "restore HUD")
	print("PAUSE_MENU ", checks, " checks, failures=", failures)
	game.shutdown(0 if failures.is_empty() else 1)
