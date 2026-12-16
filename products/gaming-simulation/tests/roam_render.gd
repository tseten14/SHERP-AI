extends SceneTree

# Measure each change at the same parked Main Street camera and solar angle.
const VARIANTS = [
	"High reference",
	"No sun shadows",
	"No ambient occlusion",
	"No screen reflections",
	"No multisampling",
	"No fog",
	"Performance",
	"Balanced",
	"Ultra",
	"Cinematic",
	"High repeat"
]
var game
var gpu = []
var intervals = []
var previous_tick = 0
var index = -1
var elapsed = 0
var last_draw = -1
var initialized = false


func _initialize():
	call_deferred("start")


func start():
	game = load("res://free_roam/game.tscn").instantiate()
	game.roam_qa = true
	root.add_child(game)
	game.roam_qa = false
	game.profile_timing = true
	game.set_weather(2)
	game.roads.density = 0
	for actor in game.roads.fleets:
		if actor.active:
			game.roads.release(actor)
	RenderingServer.viewport_set_measure_render_time(root.get_viewport_rid(), true)
	process_frame.connect(sample_frame)


func next_variant():
	index += 1
	if index == VARIANTS.size():
		process_frame.disconnect(sample_frame)
		game.shutdown()
		return
	game.set_graphics(2)
	game.sunlight.shadow_enabled = true
	game.environment.fog_enabled = true
	match VARIANTS[index]:
		"No sun shadows":
			game.sunlight.shadow_enabled = false
		"No ambient occlusion":
			game.environment.ssao_enabled = false
		"No screen reflections":
			game.environment.ssr_enabled = false
		"No multisampling":
			root.msaa_3d = Viewport.MSAA_DISABLED
		"No fog":
			game.environment.fog_enabled = false
		"Performance":
			game.set_graphics(0)
		"Balanced":
			game.set_graphics(1)
		"Ultra":
			game.set_graphics(3)
		"Cinematic":
			game.set_graphics(4)
	game.track_finishes()
	gpu.clear()
	intervals.clear()
	elapsed = 0
	previous_tick = Time.get_ticks_usec()


func sample_frame():
	if not initialized:
		if not game.active or game.car.contacts < 3 or not game.pending.is_empty():
			return
		initialized = true
		game.car.freeze = true
		game.set_physics_process(false)
		for actor in game.people.agents:
			actor.node.hide()
		next_variant()
	if Engine.get_frames_drawn() == last_draw:
		RenderingServer.force_draw(false)
	last_draw = Engine.get_frames_drawn()
	elapsed += 1
	var now = Time.get_ticks_usec()
	if elapsed > 90:
		intervals.append((now - previous_tick) / 1000.)
		gpu.append(RenderingServer.viewport_get_measured_render_time_gpu(root.get_viewport_rid()))
	previous_tick = now
	if gpu.size() == 240:
		gpu.sort()
		intervals.sort()
		print(
			"RENDER_VARIANT ",
			JSON.stringify(
				{
					"name": VARIANTS[index],
					"samples": gpu.size(),
					"gpu_median_ms": gpu[120],
					"gpu_p95_ms": gpu[228],
					"frame_p95_ms": intervals[228],
					"draw_calls":
					Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME),
					"viewport": str(root.get_texture().get_size())
				}
			)
		)
		next_variant()
