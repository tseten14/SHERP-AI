extends Node3D
const Store = preload("res://world/store.gd")
const CityPack = preload("res://ann_arbor/city_pack.gd")
var data_dir = Store.root_path().path_join("ann-arbor")
var manifest
var views
var eye = Camera3D.new()
var hud = Label.new()
var credits = Label.new()
var resident = {}
var pending = {}
var retried = {}
var wanted = {}
var last_window = Vector2i(999, 999)
var last_forecast = Vector2i(999, 999)
var last_heading = -99
var settled_window = -1
var stream_windows = 0
var retained_cells = 0
var cell_demand = 0
var queued_cells = 0
var stale_cells = 0
var worst_attach_usec = 0
var idx = 0
var stable = 0
var landmark_qa = "--landmark-qa" in OS.get_cmdline_user_args()
var display_qa = "--native-size" in OS.get_cmdline_user_args()
var review = "--street-review" in OS.get_cmdline_user_args()
var qa = "--world-qa" in OS.get_cmdline_user_args() or landmark_qa
var pitch = -.05
var yaw = 0.
var started = Time.get_ticks_msec()
var peak = 0
var peak_memory = 0
var frame_intervals = []
var last_usec = 0
var travel = Vector3.ZERO
var visited = {}
var route = []
var route_index = 0
var metres = 0.
var travel_frames = []
var waiting_frames = 0
var route_started = 0
var streamed_contacts = 0
var next_contact_at = 15.
var verified_contacts = 0
var last_drawn_frame = -1
var forced_route_draws = 0


func _ready():
	manifest = JSON.parse_string(FileAccess.get_file_as_string(data_dir.path_join("world.json")))
	views = JSON.parse_string(FileAccess.get_file_as_string(data_dir.path_join("views.json")))
	if typeof(manifest) != TYPE_DICTIONARY or typeof(views) != TYPE_ARRAY or views.is_empty():
		push_error("Prepare the Ann Arbor manifest and camera stations before launch.")
		get_tree().quit(1)
		return
	if not CityPack.mount(data_dir, manifest):
		push_error("Cannot mount the prepared city resource pack")
		get_tree().quit(1)
		return
	var landmarks_file = data_dir.path_join("street-review.json" if review else "landmarks.json")
	if FileAccess.file_exists(landmarks_file) and (not qa or landmark_qa):
		var landmarks = JSON.parse_string(FileAccess.get_file_as_string(landmarks_file))
		if landmarks is Array and not landmarks.is_empty():
			views = landmarks if landmark_qa else landmarks + views
	if not qa or review or display_qa:
		var screen_size = DisplayServer.screen_get_usable_rect().size
		get_window().size = Vector2i(1440, 810).min(screen_size)
	if qa:
		get_window().content_scale_size = (
			Vector2i(1440, 810) if display_qa or review else Vector2i(800, 450)
		)
		get_window().content_scale_mode = Window.CONTENT_SCALE_MODE_VIEWPORT
		get_window().content_scale_aspect = Window.CONTENT_SCALE_ASPECT_KEEP
	get_viewport().msaa_3d = Viewport.MSAA_2X
	add_child(eye)
	eye.far = 650
	var sky = Sky.new()
	var panorama = ShaderMaterial.new()
	panorama.shader = preload("res://ann_arbor/sky.gdshader")
	panorama.set_shader_parameter("panorama", load(CityPack.asset(data_dir, manifest, "sky.res")))
	sky.sky_material = panorama
	var env = Environment.new()
	env.background_mode = Environment.BG_SKY
	env.sky = sky
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color("#d3d6d2")
	env.ambient_light_energy = .48
	env.ambient_light_sky_contribution = .25
	env.ssao_enabled = true
	env.ssao_radius = 1.25
	env.ssao_intensity = 1.6
	env.fog_enabled = true
	env.fog_density = .0008
	env.fog_sky_affect = .07
	var atmosphere = WorldEnvironment.new()
	atmosphere.environment = env
	add_child(atmosphere)
	var sun = DirectionalLight3D.new()
	sun.shadow_enabled = true
	sun.rotation_degrees = Vector3(-32, -58, 0)
	sun.shadow_bias = .045
	sun.directional_shadow_max_distance = 140
	sun.light_color = Color("#ffebc9")
	add_child(sun)
	add_child(hud)
	hud.visible = not review
	hud.position = Vector2(15, 12)
	add_child(credits)
	credits.position = Vector2(15, 104)
	credits.add_theme_constant_override("outline_size", 5)
	credits.text = "Geography © OpenStreetMap contributors · ODbL 1.0\nStreet trees · City of Ann Arbor\nElevation · USGS 3DEP · Aerial imagery · USDA NAIP\nFoliage, asphalt and sky · Poly Haven · CC0\nAngell Hall and Burton Memorial Tower photographs · w_lemay\nCropped facade details licensed CC BY-SA 2.0 · creativecommons.org/licenses/by-sa/2.0/\nSource URLs and adaptation notices are in the local ann-arbor/credits directory."
	credits.visible = false
	hud.add_theme_constant_override("outline_size", 4)
	DirAccess.make_dir_recursive_absolute(data_dir.path_join("views"))
	move_to_view()


func move_to_view():
	var v = views[idx]
	eye.position = Vector3(v.position[0], v.position[1], v.position[2])
	yaw = v.yaw
	pitch = v.get("pitch", -.05)
	stable = 0
	hud.text = (
		"%s  ·  Ann Arbor\nWASD move · arrows look · Q/E descend/rise · Tab next street · C credits · Esc exit\n© OpenStreetMap contributors · Ann Arbor · USGS · USDA NAIP · Poly Haven"
		% v.name
	)


func _unhandled_key_input(e):
	if e is InputEventKey and e.pressed and not e.echo:
		if e.keycode == KEY_C:
			credits.visible = not credits.visible
		if e.keycode == KEY_ESCAPE:
			get_tree().quit()
		if e.keycode == KEY_TAB:
			idx = (idx + 1) % views.size()
			move_to_view()


func stream_position():
	return eye.position


# Reprioritize at cell crossings, look-ahead boundaries and 45-degree changes.
# Local travel, including reverse, takes precedence over camera orbit.
func rank_window():
	var origin = stream_position()
	var cell = manifest.cell
	var center = Vector2i(floori(origin.x / cell), floori(-origin.z / cell))
	var axis = Vector2(travel.x, -travel.z)
	var view = Vector2(-eye.basis.z.x, eye.basis.z.z).normalized()
	var moving = axis.length_squared() > .1
	var heading = axis.normalized() if moving else view
	var sector = posmod(roundi(heading.angle() * 4. / PI), 8)
	var lead = minf(cell * 1.48, cell * .75 + axis.length() * 7.) if moving else 0.
	var predicted = Vector2(origin.x, -origin.z) + heading * lead
	var forecast = Vector2i((predicted / cell).floor())
	if center == last_window and forecast == last_forecast and sector == last_heading:
		return
	last_window = center
	last_forecast = forecast
	last_heading = sector
	stream_windows += 1
	wanted.clear()
	var priority = []
	for dx in range(-2, 3):
		for dy in range(-2, 3):
			var offset = Vector2i(dx, dy)
			var coord = center + offset
			var key = "%d_%d" % [coord.x, coord.y]
			if not manifest.chunks.has(key):
				continue
			var far = maxi(absi(dx), absi(dy)) == 2 and coord != forecast
			if far:
				key += "-far"
			var direction = Vector2(offset).normalized()
			var score = (
				offset.length_squared() - direction.dot(heading) * .54 - direction.dot(view) * .24
			)
			if coord == forecast and coord != center:
				score = .18
			priority.append([score, key])
	priority.sort_custom(func(a, b): return a[0] < b[0])
	for row in priority:
		wanted[row[1]] = true
		cell_demand += 1
		retained_cells += int(resident.has(row[1]))


func refresh():
	rank_window()
	if settled_window == stream_windows:
		return
	for k in resident.keys():
		if not wanted.has(k):
			var other = k.trim_suffix("-far") if k.ends_with("-far") else k + "-far"
			if wanted.has(other) and not resident.has(other):
				continue
			resident[k].queue_free()
			resident.erase(k)
	var attached = 0
	for k in pending.keys():
		var path = pending[k]
		var status = ResourceLoader.load_threaded_get_status(path)
		if status == ResourceLoader.THREAD_LOAD_IN_PROGRESS:
			continue
		# Worker reads cannot be interrupted. Drain obsolete jobs but keep
		# completed replacements queued until the next frame's attachment budget.
		if attached >= 1 and wanted.has(k) and status == ResourceLoader.THREAD_LOAD_LOADED:
			continue
		pending.erase(k)
		if status != ResourceLoader.THREAD_LOAD_LOADED:
			if status == ResourceLoader.THREAD_LOAD_FAILED:
				ResourceLoader.load_threaded_get(path)
			if not wanted.has(k):
				continue
			if not retried.has(k):
				retried[k] = true
				continue
			push_error("Chunk load failed after retry: " + k)
			get_tree().quit(1)
			return
		retried.erase(k)
		var packed = ResourceLoader.load_threaded_get(path)
		if wanted.has(k):
			var start_attach = Time.get_ticks_usec()
			var chunk = packed.instantiate()
			var o = manifest.chunks[k.trim_suffix("-far")].origin
			chunk.position = Vector3(o[0], 0, -o[1])
			add_child(chunk)
			resident[k] = chunk
			var other = k.trim_suffix("-far") if k.ends_with("-far") else k + "-far"
			if resident.has(other):
				resident[other].queue_free()
				resident.erase(other)
			visited[k.trim_suffix("-far")] = true
			attached += 1
			worst_attach_usec = maxi(worst_attach_usec, Time.get_ticks_usec() - start_attach)
		else:
			stale_cells += 1
	for k in wanted:
		if resident.has(k) or pending.has(k) or pending.size() >= 3:
			continue
		var path = CityPack.asset(data_dir, manifest, k + ".scn")
		if ResourceLoader.load_threaded_request(path) != OK:
			if not retried.has(k):
				retried[k] = true
				continue
			push_error("Cannot read local chunk after retry: " + k)
			get_tree().quit(1)
			return
		pending[k] = path
		queued_cells += 1
	if pending.is_empty() and resident.size() == wanted.size() and resident.has_all(wanted.keys()):
		settled_window = stream_windows
	peak = maxi(peak, resident.size())


func waypoint(i):
	var p = route[i]
	return Vector3(p[0], p[1], p[2])


func traverse(dt):
	refresh()
	if Time.get_ticks_msec() - route_started > 120000:
		push_error("Continuous traversal timed out")
		get_tree().quit(1)
		return
	if route_index >= route.size() - 1:
		travel_frames.sort()
		var report = {
			"views": idx,
			"contacts": verified_contacts,
			"distinct_chunks": visited.size(),
			"peak_chunks": peak,
			"elapsed_ms": Time.get_ticks_msec() - started,
			"median_ms": frame_intervals[frame_intervals.size() / 2],
			"p95_ms": frame_intervals[floori(frame_intervals.size() * .95)],
			"static_memory_peak": peak_memory,
			"device": RenderingServer.get_video_adapter_name(),
			"traversal_m": metres,
			"traversal_contacts": streamed_contacts,
			"traversal_frames": travel_frames.size(),
			"traversal_median_ms": travel_frames[travel_frames.size() / 2],
			"traversal_p95_ms": travel_frames[floori(travel_frames.size() * .95)],
			"waiting_frames": waiting_frames
		}
		var render_size = get_viewport().get_texture().get_size()
		report.viewport = [int(render_size.x), int(render_size.y)]
		report.forced_route_draws = forced_route_draws
		var result = FileAccess.open(
			data_dir.path_join("world-qa-native.json" if display_qa else "world-qa.json"),
			FileAccess.WRITE
		)
		result.store_string(JSON.stringify(report, "  "))
		print("WORLD_QA ", JSON.stringify(report))
		get_tree().quit()
		return
	var target = waypoint(route_index + 1)
	var next = eye.position.move_toward(target, minf(dt, .05) * 35.)
	var cell = manifest.cell
	var key = "%d_%d" % [floori(next.x / cell), floori(-next.z / cell)]
	if not resident.has(key):
		waiting_frames += 1
		return
	var step = next - eye.position
	if step.length_squared() > .00001:
		travel = step.normalized()
		eye.look_at(eye.position + travel, Vector3.UP)
	metres += step.length()
	eye.position = next
	if next.is_equal_approx(target):
		route_index += 1
	var now = Time.get_ticks_usec()
	if last_usec > 0:
		travel_frames.append((now - last_usec) / 1000.)
	last_usec = now
	peak_memory = maxi(peak_memory, int(Performance.get_monitor(Performance.MEMORY_STATIC)))
	if metres >= next_contact_at:
		var hit = eye.get_world_3d().direct_space_state.intersect_ray(
			PhysicsRayQueryParameters3D.create(next + Vector3.UP, next + Vector3.DOWN * 12)
		)
		if hit.is_empty():
			push_error("Missing collision along route at " + str(metres))
			get_tree().quit(1)
			return
		streamed_contacts += 1
		next_contact_at += 15


func _process(dt):
	if views == null:
		return
	if not route.is_empty():
		# Keep the GPU workload active if macOS suppresses presentation for an occluded window.
		var drawn = Engine.get_frames_drawn()
		if drawn == last_drawn_frame:
			RenderingServer.force_draw(false)
			forced_route_draws += 1
		last_drawn_frame = drawn
		traverse(dt)
		return
	yaw += (int(Input.is_key_pressed(KEY_LEFT)) - int(Input.is_key_pressed(KEY_RIGHT))) * dt
	pitch = clampf(
		pitch + (int(Input.is_key_pressed(KEY_UP)) - int(Input.is_key_pressed(KEY_DOWN))) * dt,
		-1.4,
		1.4
	)
	eye.rotation = Vector3(pitch, yaw, 0)
	var dir = Vector3(
		int(Input.is_key_pressed(KEY_D)) - int(Input.is_key_pressed(KEY_A)),
		int(Input.is_key_pressed(KEY_E)) - int(Input.is_key_pressed(KEY_Q)),
		int(Input.is_key_pressed(KEY_S)) - int(Input.is_key_pressed(KEY_W))
	)
	travel = eye.basis * dir.normalized()
	var next = eye.position + travel * dt * (28 if Input.is_key_pressed(KEY_SHIFT) else 8)
	var k = "%d_%d" % [floori(next.x / manifest.cell), floori(-next.z / manifest.cell)]
	if resident.has(k):
		eye.position = next
	refresh()
	if qa and Time.get_ticks_msec() - started > 180000:
		get_tree().quit(1)
	if qa and settled_window == stream_windows:
		stable += 1
		var now = Time.get_ticks_usec()
		if stable > 2 and last_usec > 0:
			frame_intervals.append((now - last_usec) / 1000.)
		last_usec = now
		peak_memory = maxi(peak_memory, int(Performance.get_monitor(Performance.MEMORY_STATIC)))
		if stable == 30:
			var ray = PhysicsRayQueryParameters3D.create(
				eye.position + Vector3.UP, eye.position + Vector3.DOWN * 12
			)
			var hit = eye.get_world_3d().direct_space_state.intersect_ray(ray)
			if hit.is_empty():
				push_error("Missing collision below " + views[idx].name)
				get_tree().quit(1)
				return
			print(
				"STATION ",
				views[idx].name,
				" camera=",
				eye.position,
				" hit=",
				hit.position,
				" resident=",
				resident.size(),
				" collider=",
				hit.collider.get_parent().name
			)
			verified_contacts += 1
			RenderingServer.force_draw(false)
			var image = get_viewport().get_texture().get_image()
			var filename = "views/%02d.png"
			if landmark_qa:
				filename = "views/landmark-%02d.png"
			if review:
				filename = "views/review-%02d.png"
			if display_qa:
				filename = "views/native-%02d.png"
			if image.save_png(data_dir.path_join(filename % idx)) != OK:
				get_tree().quit(1)
				return
			idx += 1
			if idx == views.size():
				if landmark_qa:
					print("LANDMARK_QA ", idx, " viewpoints with ground contact")
					get_tree().quit()
					return
				frame_intervals.sort()
				route = JSON.parse_string(
					FileAccess.get_file_as_string(data_dir.path_join("route.json"))
				)
				eye.position = waypoint(0)
				hud.text = "Main Street to Central Campus · Streaming test"
				last_usec = 0
				route_started = Time.get_ticks_msec()
			else:
				move_to_view()


func _exit_tree():
	# Collect outstanding worker results before the rendering and physics servers exit.
	for path in pending.values():
		if (
			ResourceLoader.load_threaded_get_status(path)
			in [ResourceLoader.THREAD_LOAD_IN_PROGRESS, ResourceLoader.THREAD_LOAD_LOADED]
		):
			ResourceLoader.load_threaded_get(path)
	pending.clear()
