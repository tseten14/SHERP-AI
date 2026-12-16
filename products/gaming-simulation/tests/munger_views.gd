extends RefCounted

# Fixed world-space review cameras. Freeze traffic, leave all drawn geometry and
# materials enabled, and keep screenshot readbacks outside the timing window.
const SPOTS = [
	["thompson", Vector3(-24.5, 25.36, 369.38), Vector3(-45.6, 32., 361.8), 64.],
	["approach", Vector3(-24.6, 24.2, 403.), Vector3(-46., 31.5, 369.), 60.],
	["entrance", Vector3(-34.8, 26.05, 361.8), Vector3(-45.6, 27.3, 361.8), 61.]
]


func capture(game, out):
	var tree = game.get_tree()
	var root = tree.root
	var rid = root.get_viewport_rid()
	game.paused = true
	tree.paused = true
	game.hud.hide()
	game.map_panel.hide()
	game.credits.hide()
	var eye = Camera3D.new()
	game.add_child(eye)
	eye.environment = game.environment
	eye.far = game.eye.far
	eye.make_current()
	var timings = FileAccess.open(out.path_join("views.csv"), FileAccess.WRITE)
	timings.store_line("view,wall_ms,gpu_ms,cpu_ms")
	for shot in SPOTS:
		eye.position = shot[1]
		eye.look_at(shot[2])
		eye.fov = shot[3]
		eye.force_update_transform()
		var last = 0
		for i in 210:
			await tree.process_frame
			RenderingServer.force_draw(false)
			var now = Time.get_ticks_usec()
			if i >= 60:
				timings.store_csv_line(PackedStringArray([shot[0], (now - last) * .001,
					RenderingServer.viewport_get_measured_render_time_gpu(rid),
					RenderingServer.viewport_get_measured_render_time_cpu(rid)]))
			last = now
		var image = root.get_texture().get_image()
		var error = image.save_png(out.path_join(shot[0] + ".png"))
		if error != OK:
			push_error("Cannot save " + shot[0])
		print("SHOT ", shot[0], " ", image.get_size(), " ",eye.position, " ",eye.fov)
	timings.close()
	tree.paused = false
