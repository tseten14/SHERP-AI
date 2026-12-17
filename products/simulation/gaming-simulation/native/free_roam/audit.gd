extends "res://free_roam/game.gd"

# Keep validation separate from the player's saved controls and normal game clock.
const CASES = [
	"empty", "downtown", "traffic", "crowd", "rain", "night", "streaming", "fullscreen", "endurance"
]
const SUBJECTS = [
	"Downtown driving",
	"Driver cockpit",
	"Main Street intersection",
	"Central Campus",
	"Residential street",
	"Shopfront",
	"Flagship sedan",
	"Street trees",
	"Aerial overview",
	"Golden hour",
	"Night driving",
	"Wet street"
]
var sample = []
var render_gpu = []
var render_cpu = []
var physics_ms = []
var ai_ms = []
var mesh_calls = []
var primitives = []
var latencies = []
var loads = {}
var case_results = []
var long_samples = []
var case_index = -1
var elapsed_case = 0.
var collecting = false
var heartbeat = 0
var last_tick = 0
var last_draw = -1
var forced = 0
var distance_start = 0.
var start_case = 0
var time_until_sample = 0.
var case_speed = 0.
var photo = -1
var output = ""
var mode = "profile"
var period = 10.
var duration = 180.
var gallery
var frames_seen = 0
var interval_sum = 0.
var sample_rng = RandomNumberGenerator.new()
var report_file
var movie_frame = 0
var frame_times = []
var recorder = AudioEffectRecord.new()
var capture_began = 0
var next_movie_time = 0.
var retire = false
var ped_limit = 16
var switches = -1
var revision = ""
var startup_ms = 0
var init_time = Time.get_ticks_msec()
var worst_interval = {}
var late_frames = 0
var stalls = 0
var compiling_at_start = {}


func pipeline_counts():
	return {
		"draw": int(Performance.get_monitor(Performance.PIPELINE_COMPILATIONS_DRAW)),
		"mesh": int(Performance.get_monitor(Performance.PIPELINE_COMPILATIONS_MESH)),
		"surface": int(Performance.get_monitor(Performance.PIPELINE_COMPILATIONS_SURFACE)),
		"specialization":
		int(Performance.get_monitor(Performance.PIPELINE_COMPILATIONS_SPECIALIZATION)),
	}


func _ready():
	roam_qa = true
	super()
	roam_qa = false
	if not manifest:
		return
	var label = "audit"
	for arg in OS.get_cmdline_user_args():
		if arg.begins_with("--label="):
			label = arg.trim_prefix("--label=").validate_filename()
		if arg.begins_with("--audit-mode="):
			mode = arg.trim_prefix("--audit-mode=")
		if arg.begins_with("--endurance="):
			duration = clampf(float(arg.trim_prefix("--endurance=")), 15., 3600.)
		if arg.begins_with("--revision="):
			revision = arg.trim_prefix("--revision=")
	output = Store.root_path().path_join("profiles").path_join(label)
	DirAccess.make_dir_recursive_absolute(output)
	gallery = JSON.parse_string(
		FileAccess.get_file_as_string(data_dir.path_join("street-review.json"))
	)
	RenderingServer.viewport_set_measure_render_time(get_viewport().get_viewport_rid(), true)
	profile_timing = true
	if mode == "weather":
		photo = -1
		begin_photo()
	elif mode == "gallery" or mode == "movie":
		if mode == "movie":
			DirAccess.make_dir_recursive_absolute(output.path_join("frames"))
			AudioServer.add_bus_effect(0, recorder)
		begin_photo()
	else:
		begin_case()


func scene_lane(point):
	return roads.nearest(point, roads.nearby(point))


func set_population(count, walkers):
	roads.density = count
	ped_limit = walkers
	for a in roads.fleets:
		if a.active:
			roads.release(a)
	for a in people.agents:
		a.node.hide()
		a.path = PackedVector3Array()
		a.wait = 0. if a.id < walkers else 100000.
	roads.timer = 0.


func begin_case():
	case_index += 1
	if case_index == CASES.size() or (mode == "startup" and case_index == 1):
		retire = true
		report_file = FileAccess.open(output.path_join("scenarios.json"), FileAccess.WRITE)
		report_file.store_string(
			JSON.stringify(
				{
					"revision": revision,
					"device": RenderingServer.get_video_adapter_name(),
					"engine": Engine.get_version_info().string,
					"os": OS.get_version(),
					"cases": case_results,
					"endurance_samples": long_samples,
					"startup_ms": startup_ms,
					"stream":
					{
						"windows": stream_windows,
						"demand": cell_demand,
						"retained": retained_cells,
						"requests": queued_cells,
						"stale": stale_cells,
						"resident_peak": peak,
						"worst_attach_ms": worst_attach_usec / 1000.
					},
					"viewport": str(get_viewport().get_texture().get_size()),
					"quality": PRESETS[preset]
				},
				"  "
			)
		)
		report_file.close()
		print("AUDIT_COMPLETE ", output)
		shutdown()
		return
	var name_case = CASES[case_index]
	worst_interval = {}
	late_frames = 0
	stalls = 0
	compiling_at_start = pipeline_counts()
	get_window().mode = (
		Window.MODE_FULLSCREEN if name_case == "fullscreen" else Window.MODE_WINDOWED
	)
	set_population(
		[0, 8, 16, 8, 8, 8, 8, 8, 16][case_index], [0, 8, 8, 16, 8, 8, 8, 8, 16][case_index]
	)
	reset_to(spawn_lane)
	set_weather([0, 0, 0, 0, 4, 3, 0, 2, 0][case_index])
	camera_mode = 0
	camera_snap = true
	elapsed_case = 0.
	collecting = false
	last_tick = 0
	forced = 0
	case_speed = 0.
	time_until_sample = 1.
	start_case = Time.get_ticks_msec()
	frames_seen = 0
	interval_sum = 0.
	sample_rng.seed = 71
	for series in [
		sample, render_gpu, render_cpu, physics_ms, ai_ms, mesh_calls, primitives, latencies
	]:
		series.clear()
	loads.clear()


func begin_photo():
	print("PHOTO ", photo + 1)
	photo += 1
	if (
		photo >= SUBJECTS.size()
		or (mode == "movie" and photo > 0)
		or (mode == "weather" and photo >= WEATHERS.size())
	):
		retire = true
		print("VISUAL_AUDIT ", output)
		shutdown()
		return
	var target = roads.lanes[spawn_lane].a
	if mode == "gallery" and photo in [3, 7]:
		target = Vector3(230, 29, -182)
	if mode == "gallery" and photo == 4:
		for l in roads.lanes:
			if l.street in ["Packard Street", "Oakland Avenue"] and l.length > 20:
				target = l.a
				break
	reset_to(scene_lane(target))
	set_population(8, 14)
	if mode == "weather":
		set_weather(photo)
		camera_mode = 0
	else:
		set_weather(
			2 if photo == 9 or mode == "movie" else 3 if photo == 10 else 4 if photo == 11 else 0
		)
		camera_mode = 2 if photo == 1 else 3 if photo == 6 else 0
	camera_snap = true
	elapsed_case = 0.


func drive_input():
	var l = roads.lanes[qa_lane]
	var ahead = (car.position - l.a).dot(l.dir)
	var next = next_straight(l)
	if ahead > l.length - .6 and next >= 0:
		qa_lane = next
		l = roads.lanes[next]
		ahead = (car.position - l.a).dot(l.dir)
	next = next_straight(l)
	var look = clampf(absf(car.speed) * .65 + 3., 4., 13.)
	var aim = l.a + l.dir * clampf(ahead + look, 0, l.length)
	if ahead + look > l.length and next >= 0:
		var n = roads.lanes[next]
		aim = n.a + n.dir * minf(n.length, ahead + look - l.length)
	var direction = car.position.direction_to(aim)
	car.steer_input = clampf(
		atan2(direction.dot(car.basis.x), direction.dot(car.basis.z)) * 2.6, -1, 1
	)
	var target_speed = 17.5 if case_index == 6 else 9.
	if mode == "gallery" and photo in [2, 3, 5, 6, 7, 8]:
		target_speed = 0.
	car.throttle = .86 if car.speed < target_speed else 0.
	car.pedal = .4 if car.speed > target_speed + 1. else 0.
	if case_index == 8:
		var segment = floori(elapsed_case / 24.)
		if segment != switches:
			switches = segment
			set_pause(true)
			set_pause(false)
			car.setup(directory, MODELS[segment % 3])
			set_graphics(segment % 4)
			set_weather(segment % 5)
			camera_mode = segment % 5
			var target_lane = spawn_lane
			if segment % 2 != 0:
				target_lane = scene_lane(Vector3(174, 22, -174))
			reset_to(target_lane)


func camera_update(dt):
	super(dt)
	if mode != "gallery":
		return
	if photo in [2, 5]:
		var station = gallery[0] if photo == 2 else gallery[3]
		eye.position = Vector3(station.position[0], station.position[1], station.position[2])
		eye.rotation = Vector3(station.pitch, station.yaw, 0)
	elif photo == 8:
		eye.position = car.position + Vector3(16, 49, 16)
		eye.look_at(car.position)
	elif photo == 6:
		eye.position = car.position + car.basis * Vector3(2.8, 1.46, 4.5)
		eye.look_at(car.position + Vector3.UP * .72)


func percentile(a, p):
	if a.is_empty():
		return 0.
	var sorted = a.duplicate()
	sorted.sort()
	return snappedf(sorted[mini(sorted.size() - 1, floori(p * sorted.size()))], .001)


func stats():
	var compiled = pipeline_counts()
	for field in compiled:
		compiled[field] -= compiling_at_start[field]
	return {
		"scenario": CASES[case_index],
		"pipeline_counts": compiled,
		"above_60hz_budget": late_frames,
		"over_50_ms": stalls,
		"slowest": worst_interval,
		"samples": frames_seen,
		"mean_fps": 1000. * frames_seen / maxf(.01, interval_sum),
		"median_ms": percentile(sample, .5),
		"p95_ms": percentile(sample, .95),
		"p99_ms": percentile(sample, .99),
		"p999_ms": percentile(sample, .999),
		"one_percent_low_fps": 1000. / maxf(.001, percentile(sample, .99)),
		"cpu_render_p95_ms": percentile(render_cpu, .95),
		"gpu_p95_ms": percentile(render_gpu, .95),
		"physics_p95_ms": percentile(physics_ms, .95),
		"ai_p95_ms": percentile(ai_ms, .95),
		"draw_calls_p50": percentile(mesh_calls, .5),
		"rendered_primitives_p50": percentile(primitives, .5),
		"texture_bytes": Performance.get_monitor(Performance.RENDER_TEXTURE_MEM_USED),
		"video_bytes": Performance.get_monitor(Performance.RENDER_VIDEO_MEM_USED),
		"static_bytes": Performance.get_monitor(Performance.MEMORY_STATIC),
		"chunk_ready_p95_ms": percentile(latencies, .95),
		"chunk_observations": latencies.size(),
		"forced_draws": forced,
		"travel_m": km - distance_start,
		"max_mps": case_speed,
		"weather": WEATHERS[weather],
		"traffic_limit": roads.density,
		"pedestrian_limit": ped_limit,
		"viewport": str(get_viewport().get_texture().get_size()),
		"physical_seconds": elapsed_case,
		"wall_seconds": (Time.get_ticks_msec() - start_case) / 1000.
	}


func _physics_process(dt):
	super(dt)
	if active and not closing:
		elapsed_case += dt
		case_speed = maxf(case_speed, absf(car.speed))


func _process(dt):
	if closing or retire:
		return
	super(dt)
	var tick = Time.get_ticks_usec()
	if tick - heartbeat > 15000000:
		heartbeat = tick
		print(
			"AUDIT_STATE ",
			[
				case_index,
				photo,
				elapsed_case,
				active,
				paused,
				car.position,
				spawn_point,
				resident.has(cell_key(spawn_point)),
				pending.size()
			]
		)
	for k in pending:
		if not loads.has(k):
			loads[k] = tick
	for k in loads.keys():
		if not pending.has(k):
			if resident.has(k):
				latencies.append((tick - loads[k]) / 1000.)
			loads.erase(k)
	if Engine.get_frames_drawn() == last_draw:
		RenderingServer.force_draw(false)
		forced += 1
	last_draw = Engine.get_frames_drawn()
	if not active:
		return
	if startup_ms == 0:
		startup_ms = Time.get_ticks_msec() - init_time
	if mode in ["gallery", "weather"]:
		if elapsed_case > 2.5 and (pending.is_empty() or elapsed_case > 5.):
			RenderingServer.force_draw(false)
			get_viewport().get_texture().get_image().save_jpg(
				output.path_join(
					(
						"%02d-%s.jpg"
						% [photo, WEATHERS[photo] if mode == "weather" else SUBJECTS[photo]]
					)
				),
				.92
			)
			begin_photo()
		return
	if mode == "movie":
		if elapsed_case >= next_movie_time:
			if movie_frame == 0:
				capture_began = Time.get_ticks_usec()
				recorder.set_recording_active(true)
			frame_times.append((Time.get_ticks_usec() - capture_began) / 1000000.)
			RenderingServer.force_draw(false)
			get_viewport().get_texture().get_image().save_jpg(
				output.path_join("frames/%04d.jpg" % movie_frame), .91
			)
			movie_frame += 1
			next_movie_time = elapsed_case + 1. / 24.
		if elapsed_case >= 12.:
			recorder.set_recording_active(false)
			var audio = recorder.get_recording()
			audio.save_to_wav(output.path_join("drive.wav"))
			var timing = FileAccess.open(output.path_join("frame-times.json"), FileAccess.WRITE)
			timing.store_string(JSON.stringify(frame_times))
			timing.close()
			begin_photo()
		return
	if elapsed_case < 2.0:
		return
	if not collecting:
		collecting = true
		distance_start = km
	elif last_tick > 0:
		var interval = (tick - last_tick) / 1000.
		# Preserve rare spikes even when the percentile reservoir discards them.
		# A respawn can include frames waiting for new colliders to arrive.
		late_frames += int(interval > 1000. / 60.)
		stalls += int(interval > 50.)
		if interval > worst_interval.get("ms", 0.):
			worst_interval = {
				"ms": interval,
				"simulation_s": snappedf(elapsed_case, .001),
				"pending": pending.size(),
				"preset": PRESETS[preset],
				"weather": WEATHERS[weather]
			}
		interval_sum += interval
		frames_seen += 1
		var slot = (
			frames_seen - 1 if frames_seen <= 4096 else sample_rng.randi_range(0, frames_seen - 1)
		)
		if slot < 4096:
			var rid = get_viewport().get_viewport_rid()
			var buffers = [
				sample, render_gpu, render_cpu, physics_ms, ai_ms, mesh_calls, primitives
			]
			var values = [
				interval,
				RenderingServer.viewport_get_measured_render_time_gpu(rid),
				RenderingServer.viewport_get_measured_render_time_cpu(rid),
				Performance.get_monitor(Performance.TIME_PHYSICS_PROCESS) * 1000.,
				last_ai_usec / 1000.,
				Performance.get_monitor(Performance.RENDER_TOTAL_DRAW_CALLS_IN_FRAME),
				Performance.get_monitor(Performance.RENDER_TOTAL_PRIMITIVES_IN_FRAME)
			]
			for j in buffers.size():
				if slot >= buffers[j].size():
					buffers[j].append(values[j])
				else:
					buffers[j][slot] = values[j]
	last_tick = tick
	if case_index == 8 and elapsed_case >= time_until_sample:
		long_samples.append(
			[
				elapsed_case,
				Performance.get_monitor(Performance.MEMORY_STATIC),
				Performance.get_monitor(Performance.RENDER_TEXTURE_MEM_USED),
				Performance.get_monitor(Performance.OBJECT_COUNT),
				resident.size(),
				roads.finished_edges,
				people.completions
			]
		)
		time_until_sample += 5.
	if elapsed_case >= (duration if case_index == 8 else period) + 2.:
		case_results.append(stats())
		print("PROFILE ", JSON.stringify(case_results[-1]))
		begin_case()
