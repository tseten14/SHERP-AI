extends SceneTree

# Test-only driver. The normal web player still owns rendering, encoding and input.
const Frontage = preload("res://free_roam/munger_front.gd")
const Route = preload("munger_route.gd")
var driver = Route.new()
var game
var departure = 0.
var arrival = 0.
var first_draw = 0
var observed = 0
var gpu = PackedFloat32Array()
var calls = PackedInt32Array()
var triangles = PackedInt32Array()
var peak_video = 0


func record_draw(rid):
	if observed == game.web_player.draws:
		return
	observed = game.web_player.draws
	var ms = RenderingServer.viewport_get_measured_render_time_gpu(rid)
	if ms > 0.:
		gpu.append(ms)
	var count = 0
	var primitives = 0
	for pass_type in [RenderingServer.VIEWPORT_RENDER_INFO_TYPE_VISIBLE, RenderingServer.VIEWPORT_RENDER_INFO_TYPE_SHADOW]:
		count += RenderingServer.viewport_get_render_info(rid, pass_type, RenderingServer.VIEWPORT_RENDER_INFO_DRAW_CALLS_IN_FRAME)
		primitives += RenderingServer.viewport_get_render_info(rid, pass_type, RenderingServer.VIEWPORT_RENDER_INFO_PRIMITIVES_IN_FRAME)
	calls.append(count)
	triangles.append(primitives)
	peak_video = maxi(peak_video, RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_VIDEO_MEM_USED))


func median(samples):
	if samples.is_empty():
		return null
	samples.sort()
	var mid = samples.size() >> 1
	return (samples[mid] + samples[(samples.size() - 1) >> 1]) * .5


func _initialize():
	AudioServer.set_bus_mute(0, true)
	call_deferred("run")


func control():
	if driver.done or driver.failed or game.closing:
		return
	if game.paused:
		driver.abort_drive("Unexpected pause")
		return
	if departure == 0.:
		first_draw = game.web_player.draws
		departure = Time.get_unix_time_from_system() * 1000.
		print("WEB_DEPARTURE ", departure)
	# drive() calls game._physics_process once and sets the player's inputs.
	driver.drive(1. / Engine.physics_ticks_per_second)
	if driver.done or driver.failed:
		arrival = Time.get_unix_time_from_system() * 1000.


func run():
	var data = OS.get_environment("SHERPAI_GAME_DATA")
	if not FileAccess.file_exists(data.path_join(".web-munger")) or RenderingServer.render_loop_enabled \
			or Engine.physics_ticks_per_second != 60 or "--fixed-fps" in OS.get_cmdline_args() \
			or DisplayServer.get_name() == "headless" or not OS.has_environment("SHERPAI_GAME_SECRET"):
		push_error("Run site_native.py --web-munger with the offline policy")
		quit(1)
		return
	game = load("res://free_roam/game.tscn").instantiate()
	root.add_child(game)
	# --script suppresses the interactive branch of _ready. It already applied
	# the explicit sedan and Cinematic launch settings to a fresh disposable home.
	game.player_session = true
	if not game.web_player or game.directory == "" or game.preset != 4 or game.preferences.graphics != 4 \
			or game.preferences.vehicle != 0 or not AudioServer.is_bus_mute(0):
		game.report_stage("failed")
		quit(1)
		return
	Engine.max_fps = game.render_cap()
	root.size_changed.connect(game.settle_quality)
	driver.setup(game)
	if driver.failed:
		game.report_stage("failed")
		game.shutdown(1)
		return
	var rid = root.get_viewport_rid()
	RenderingServer.viewport_set_measure_render_time(rid, true)
	game.report_stage("world")
	var deadline = Time.get_ticks_msec() + 80000
	while not (game.playable_reported and game.wheel_ticks > 90 and game.resident.size() >= 24 \
			and FileAccess.file_exists(data.path_join("web-drive-ready"))):
		await process_frame
		if game.closing:
			return
		if Time.get_ticks_msec() >= deadline:
			game.report_stage("failed")
			game.shutdown(1)
			return
	var prototype = false
	for child in game.get_children():
		if child is Frontage:
			prototype = child.visible and is_instance_valid(child.active)
	game.set_physics_process(false)
	physics_frame.connect(control)
	var progress = 0.
	deadline = Time.get_ticks_msec() + 390000
	while not (game.closing or driver.failed or driver.done):
		await process_frame
		if departure > 0.:
			record_draw(rid)
		if driver.elapsed >= progress:
			print("WEB_PROGRESS ", roundi(driver.metres), " m, lane ", Route.PATH[driver.index])
			progress += 15.
		if Time.get_ticks_msec() >= deadline:
			driver.abort_drive("Real-time limit exceeded")
	physics_frame.disconnect(control)
	if game.closing:
		return
	game.set_physics_process(true)
	var result = driver.summary()
	result.merge({
		"departureMs": departure, "arrivalMs": arrival, "physicsHz": Engine.physics_ticks_per_second,
		"draws": game.web_player.draws - first_draw, "cap": Engine.max_fps, "preset": game.graphics_label(),
		"adapter": RenderingServer.get_video_adapter_name(), "renderer": RenderingServer.get_current_rendering_driver_name(),
		"prototypeLoaded": prototype, "gpuMedianMs": median(gpu), "drawCallsMedian": median(calls),
		"trianglesMedian": median(triangles), "videoBytesPeak": peak_video,
		"peakCells": game.peak, "visitedCells": game.visited.size()
	})
	# Let the browser exit through the standard UI after it has read the result.
	print("WEB_ROUTE ", JSON.stringify(result))
