extends SceneTree

# Wall-clock Metal test. Never use --fixed-fps or the headless renderer here.
const Views = preload("munger_views.gd")
const Route = preload("munger_route.gd")
var driver = Route.new()
var game
var rid
var out
var trace
var last
var begin
var frames = 0
var report_at = 0
var automatic_draws = 0
var windowed = false
var last_window_draw = 0
var hidden_since = 0
var hidden_updates = 0
var pending_rows := PackedStringArray()
var deadline


func _initialize():
	AudioServer.set_bus_mute(0, true)
	call_deferred("run")


func control():
	driver.drive(1. / Engine.physics_ticks_per_second)


func sample():
	var start = Time.get_ticks_usec()
	if windowed:
		if not DisplayServer.window_can_draw():
			hidden_updates += 1
			if hidden_since == 0:
				hidden_since = start
			if start - hidden_since > 2000000:
				driver.abort_drive("Window cannot present. Keep the game visible for this test.")
			return
		hidden_since = 0
		var draw = Engine.get_frames_drawn()
		if draw == last_window_draw:
			if start - last > 5000000:
				driver.abort_drive("Window did not draw for five seconds")
			return
		last_window_draw = draw
		automatic_draws += 1
	else:
		automatic_draws += int(game.draw_offscreen())
	var now = Time.get_ticks_usec()
	var visible = RenderingServer.VIEWPORT_RENDER_INFO_TYPE_VISIBLE
	var shadow = RenderingServer.VIEWPORT_RENDER_INFO_TYPE_SHADOW
	var calls = RenderingServer.VIEWPORT_RENDER_INFO_DRAW_CALLS_IN_FRAME
	var primitives = RenderingServer.VIEWPORT_RENDER_INFO_PRIMITIVES_IN_FRAME
	var row = PackedStringArray([
		frames, (now - begin) * .001, driver.metres, (now - last) * .001,
		(now - start) * .001, RenderingServer.viewport_get_measured_render_time_cpu(rid),
		RenderingServer.viewport_get_measured_render_time_gpu(rid), root.scaling_3d_scale,
		RenderingServer.viewport_get_render_info(rid, visible, calls), RenderingServer.viewport_get_render_info(rid, shadow, calls),
		RenderingServer.viewport_get_render_info(rid, visible, primitives), RenderingServer.viewport_get_render_info(rid, shadow, primitives),
		OS.get_static_memory_usage(), RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_VIDEO_MEM_USED),
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TEXTURE_MEM_USED), RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_BUFFER_MEM_USED),
		game.resident.size(), game.visited.size(), game.worst_attach_usec, game.queued_cells,
		RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_PIPELINE_COMPILATIONS_DRAW)
	])
	# Numeric fields only. Avoid synchronous per-frame disk writes in the
	# timing window. The route deadline bounds the accumulated trace.
	pending_rows.append(",".join(row))
	last = now
	frames += 1
	if now >= report_at:
		print("FRAME ", row, " fps ", frames * 1e6 / (now - begin), " hidden updates ", hidden_updates)
		report_at = now + 15000000


func run():
	var args = OS.get_cmdline_user_args()
	windowed = "--window" in args
	var retina = "--retina" in args
	if args.size() < 2 or DisplayServer.get_name() == "headless" or RenderingServer.render_loop_enabled != windowed \
			or Engine.physics_ticks_per_second != 60 or "--fixed-fps" in OS.get_cmdline_args():
		push_error("Need Metal, matching render loop, 60 Hz physics, output directory and render cap")
		quit(1)
		return
	out = args[0]
	root.title = "SherpAI | Munger to Hadley · offline test"
	if not windowed:
		root.unfocusable = true
		root.mode = Window.MODE_MINIMIZED
		root.content_scale_size = Vector2i(3024, 1834) if retina else Vector2i(1280, 720)
		root.content_scale_mode = Window.CONTENT_SCALE_MODE_VIEWPORT
		root.content_scale_aspect = Window.CONTENT_SCALE_ASPECT_KEEP
	game = load("res://free_roam/game.tscn").instantiate()
	root.add_child(game)
	driver.setup(game)
	if driver.failed or game.player_session or not AudioServer.is_bus_mute(0):
		game.shutdown(1)
		return
	game.set_graphics(4)
	if windowed or retina:
		# Same adaptive controller and maximized layout as Launch Game. Keep
		# the scripted session isolated from the user's saved preferences.
		game.adaptive = game.Quality.new()
		root.size_changed.connect(game.settle_quality)
	if windowed:
		root.mode = Window.MODE_MAXIMIZED
	Engine.max_fps = game.render_cap() if args[1] == "live" else int(args[1])
	rid = root.get_viewport_rid()
	RenderingServer.viewport_set_measure_render_time(rid, true)
	print("METAL ", RenderingServer.get_video_adapter_name(), " ", RenderingServer.get_current_rendering_driver_name(),
		" Hz ",Engine.physics_ticks_per_second, " cap ", Engine.max_fps, " scale ", root.scaling_3d_scale)
	deadline = Time.get_ticks_msec() + 80000
	var log_at = 0
	while not (game.active and game.wheel_ticks > 90 and game.resident.size() >= 24):
		await process_frame
		if Time.get_ticks_msec() >= log_at:
			print("WARMUP ", root.size, " draw count ", Engine.get_frames_drawn(),
				" physics ", Engine.get_physics_frames(), " wheels ", game.wheel_ticks,
				" resident ", game.resident.size(), " pending ", game.pending.size(),
				" focused ", root.has_focus(), " can draw ", DisplayServer.window_can_draw())
			log_at = Time.get_ticks_msec() + 5000
		if Time.get_ticks_msec() > deadline or game.closing:
			game.shutdown(1)
			return
		if not windowed:
			game.draw_offscreen()
	game.set_physics_process(false)
	if "--views" in args:
		await Views.new().capture(game, out)
		game.shutdown(0)
		return
	physics_frame.connect(control)
	trace = FileAccess.open(out.path_join("frames.csv"), FileAccess.WRITE)
	trace.store_line("frame,time_ms,metres,wall_ms,draw_ms,cpu_ms,gpu_ms,scale,visible_calls,shadow_calls,visible_tri,shadow_tri,static_bytes,video_bytes,texture_bytes,buffer_bytes,resident,visited,worst_attach_us,queued,compilations")
	begin = Time.get_ticks_usec()
	last = begin
	last_window_draw = Engine.get_frames_drawn()
	deadline = begin + 390000000
	while not (driver.done or driver.failed or game.closing):
		await process_frame
		sample()
		if last >= deadline or ("--probe" in args and last > begin + 22000000):
			break
	physics_frame.disconnect(control)
	trace.store_string("\n".join(pending_rows) + "\n")
	trace.close()
	var result = driver.summary()
	result.merge({"adapter": RenderingServer.get_video_adapter_name(), "driver": RenderingServer.get_current_rendering_driver_name(),
		"physics_hz": Engine.physics_ticks_per_second, "cap": Engine.max_fps, "frames": frames,
		"automatic_draws": automatic_draws, "windowed": windowed, "hidden_updates": hidden_updates,
		"size": str(root.get_texture().get_size()), "preset": game.graphics_label(),
		"peak_cells": game.peak, "visited_cells": game.visited.size()})
	print("ROUTE ",JSON.stringify(result))
	var report = FileAccess.open(out.path_join("route.json"), FileAccess.WRITE)
	report.store_string(JSON.stringify(result,"  "))
	report.close()
	game.shutdown(0 if driver.done or ("--probe" in args and not driver.failed) else 1)
