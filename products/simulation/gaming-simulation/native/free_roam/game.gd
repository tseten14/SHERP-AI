extends "res://ann_arbor/world.gd"

const Liberty = preload("res://free_roam/liberty.gd")
const Vehicle = preload("res://free_roam/vehicle.gd")
const Streets = preload("res://free_roam/streets.gd")
const People = preload("res://free_roam/people.gd")
const Sound = preload("res://free_roam/sound.gd")
const Effects = preload("res://free_roam/effects.gd")
const MapPanel = preload("res://free_roam/minimap.gd")
const Daylight = preload("res://free_roam/daylight.gd")
const WEATHERS = [
	"Clear",
	"Cloudy",
	"Golden hour",
	"Night",
	"Rain",
	"Light rain",
	"Fog",
	"Snow",
	"Night rain",
	"Twilight",
	"Wet dusk"
]
const CAMERAS = ["Chase", "Hood", "Cockpit", "Orbit", "Cinematic"]
const PRESETS = ["Performance", "Balanced", "Quality", "Ultra", "Cinematic"]
const MODELS = ["sedan-detail", "suv", "pickup"]
const Quality = preload("res://free_roam/quality.gd")
const Preferences = preload("res://free_roam/preferences.gd")
var car = Vehicle.new()
var roads = Streets.new()
var people = People.new()
var sound = Sound.new()
var fx = Effects.new()
var map_panel = MapPanel.new()
var menu = preload("res://free_roam/pause_menu.gd").new()
var choices = menu.choices
var interior = preload("res://free_roam/interior.gd").new()
var preferences = Preferences.new()
var journey
var player_session = false
var web_player
var last_offscreen_draw = -1
var offscreen_draws = 0
var fps_from_ms = -1
var fps_from_draw = 0
var fps_text = "…"
var adaptive
var quality_benchmark
var measured_frame = -1
var first_frame_ms = 0
var playable_reported = false
var launch_frame = 0
var spawn_started = 0
var spawn_frames = 0
var spawn_progress = 0
var stage = ""
var returning_to_maximized = false
var binding = ""
var directory = ""
var spawn_lane = 0
var current_lane = 0
var spawn_point = Vector3.ZERO
var active = false
var paused = false
var environment
var sunlight
var weather = 0
var liberty
var applied_quality = {}
var preset = 2
var camera_mode = 0
var orbit = .65
var look_yaw = 0.
var look_pitch = 0.
var camera_snap = true
var previous_pose := Transform3D.IDENTITY
var current_pose := Transform3D.IDENTITY
var exterior_rest := Transform3D.IDENTITY
var exterior_id := 0
var last_render_tick = 0
var frames = []
var km = 0.
var last_position = Vector3.ZERO
var hud_timer = 0.
var wheel_ticks = 0
var qa_clock = 0.
var qa_blockage = {}
var qa_step = 0
var qa_lane = 0
var qa_brake = -1.
var qa_start_cell = ""
var qa_cells = {}
var roam_qa = "--roam-qa" in OS.get_cmdline_user_args()
var screenshot_count = 0
var capture_after_frame = 0
var profile_timing = false
var last_ai_usec = 0
var closing = false
var qa_start = 0
var sample_max_speed = 0.
var output_dir
var reset_requested = false
var street_lights = {}
var material_state = {}
var wet_materials = []
var camera_fov = [66., 72., 76., 59., 48.]


# The budget controls automatic scaling only. Present at display cadence
# in a window, or as fast as the bounded loopback stream can consume frames.
func render_cap():
	return 0


func draw_offscreen():
	# Called before the next camera update, only with --disable-render-loop.
	# Metal can still draw after a resource upload (e.g. the minimap). Use
	# that completed frame once, or draw the last scene update ourselves.
	# Forced draws don't advance the engine's automatic draw counter.
	var automatic = Engine.get_frames_drawn()
	var fresh = last_offscreen_draw >= 0 and automatic != last_offscreen_draw
	last_offscreen_draw = automatic
	if not fresh:
		eye.force_update_transform()
		RenderingServer.force_draw(false)
	offscreen_draws += 1
	return fresh


func render_count():
	return Engine.get_frames_drawn() if RenderingServer.render_loop_enabled else offscreen_draws


func native_fps():
	# Use actual draw advances. A process tick need not produce a frame.
	var now = Time.get_ticks_msec()
	var elapsed = now - fps_from_ms
	if fps_from_ms < 0 or elapsed >= 1000:
		var count = render_count()
		fps_text = "…" if fps_from_ms < 0 else str(roundi((count - fps_from_draw) * 1000. / elapsed))
		fps_from_draw = count
		fps_from_ms = now
	return fps_text


func _enter_tree():
	if OS.has_environment("SHERPAI_GAME_SECRET") and not RenderingServer.render_loop_enabled:
		web_player = preload("res://free_roam/web_player.gd").new()
		web_player.prepare(get_window())


func _ready():
	var args = OS.get_cmdline_user_args()
	if "--journey-qa" in args or "--journey-smoke" in args or "--journey-hold" in args:
		journey = load("res://free_roam/journey.gd").new()
	player_session = not roam_qa and journey == null and "--script" not in OS.get_cmdline_args()
	if player_session and "--quality-benchmark" in args:
		player_session = false
		quality_benchmark = preload("res://free_roam/quality_benchmark.gd").new()
	if not roam_qa:
		preferences.apply_launch(args)
	report_stage("engine")
	super()
	if not manifest or not eye.is_inside_tree():
		report_stage("failed")
		return
	var frontage = preload("res://free_roam/munger_front.gd").new()
	add_child(frontage)
	frontage.setup(self)
	if FileAccess.file_exists(Liberty.PATH):
		liberty = Liberty.new()
		preferences.file_path = "user://liberty.cfg"
	if player_session:
		preferences.read_file()
		preferences.apply_launch(args)
	var file = JSON.parse_string(
		FileAccess.get_file_as_string(data_dir.path_join("free-roam.json"))
	)
	if (
		not file is Dictionary
		or file.get("version") != 1
		or file.get("cityPack") != manifest.get("cityPack")
		or not file.get("directory") is String
		or not file.directory.begins_with("roam-")
		or file.directory != file.directory.get_file()
		or not file.directory.replace("-", "_").is_valid_ascii_identifier()
	):
		report_stage("failed")
		push_error("Prepare Free Roam for this city build with worldbuild/free_roam.py")
		get_tree().quit(1)
		return
	directory = data_dir.path_join(file.directory)
	output_dir = data_dir.path_join("free-roam-qa")
	if roam_qa:
		DirAccess.make_dir_recursive_absolute(output_dir)
	add_child(car)
	car.freeze = true
	car.setup(directory, MODELS[preferences.vehicle])
	if not car.visual or car.wheels.size() != 4:
		report_stage("failed")
		get_tree().quit(1)
		return
	report_stage("vehicle")
	car.add_child(interior)
	interior.hide()
	add_child(roads)
	add_child(people)
	spawn_lane = roads.setup(directory, data_dir, car, people)
	people.setup(directory, data_dir, car, roads)
	car.add_child(sound)
	sound.setup(directory, car)
	add_child(fx)
	fx.setup(car)
	environment = find_children("*", "WorldEnvironment", true, false)[0].environment
	sunlight = find_children("*", "DirectionalLight3D", true, false)[0]

	if (
		sound.tracks.size() != 7
		or not spawn_lane is int
		or spawn_lane < 0
		or spawn_lane >= roads.lanes.size()
	):
		report_stage("failed")
		get_tree().quit(1)
		return
	if liberty:
		liberty.align_stops(roads)
		if player_session:
			spawn_lane = Liberty.APPROACH
	reset_to(spawn_lane)
	add_child(map_panel)
	map_panel.roads = roads
	map_panel.car = car
	map_panel.clip_contents = true
	map_panel.mouse_filter = Control.MOUSE_FILTER_IGNORE
	process_mode = Node.PROCESS_MODE_ALWAYS
	for child in get_children():
		child.process_mode = Node.PROCESS_MODE_PAUSABLE
	add_child(menu)
	var backdrop = StyleBoxFlat.new()
	backdrop.bg_color = Color("#101820e6")
	backdrop.border_color = Color("#ebac58")
	backdrop.border_width_left = 3
	backdrop.set_corner_radius_all(5)
	backdrop.set_content_margin_all(10)
	backdrop.content_margin_left = 15
	backdrop.content_margin_right = 15
	hud.add_theme_stylebox_override("normal", backdrop)
	hud.add_theme_font_override("font", menu.bold)
	hud.add_theme_constant_override("outline_size", 0)
	hud.add_theme_constant_override("line_spacing", 2)
	hud.add_theme_font_size_override("font_size", 16)
	get_tree().auto_accept_quit = false
	get_window().close_requested.connect(
		func():
			if roam_qa:
				print("QA window requested close at ", qa_clock)
			shutdown()
	)
	apply_preferences()
	build_menu()
	report_stage("world")
	launch_frame = Engine.get_frames_drawn()
	hud.text = "Loading South Main Street…"
	credits.text += "\nVehicles and skinned people · see local mobility credits. Traffic and signal timing are simulated."
	get_window().focus_exited.connect(
		func():
			if active and player_session and not web_player and not closing:
				set_pause(true)
	)
	if journey:
		add_child(journey)
	if player_session or quality_benchmark:
		Engine.max_fps = render_cap()
		get_window().size_changed.connect(settle_quality)
	if web_player:
		add_child(web_player)
	elif (player_session or journey or quality_benchmark) and DisplayServer.get_name() != "headless":
		get_window().min_size = Vector2i(660, 450)
		get_window().mode = Window.MODE_MAXIMIZED
	if roam_qa:
		get_window().content_scale_size = Vector2i(1920, 1080)
		get_window().content_scale_mode = Window.CONTENT_SCALE_MODE_VIEWPORT
		get_window().content_scale_aspect = Window.CONTENT_SCALE_ASPECT_KEEP
		get_window().size = Vector2i(1440, 810)
		qa_start = Time.get_ticks_msec()
		if "--quiet-window" in OS.get_cmdline_user_args():
			get_window().unfocusable = true
			get_window().mode = Window.MODE_MINIMIZED


func stream_position():
	return car.position if car.is_inside_tree() else eye.position


func cell_key(p):
	return "%d_%d" % [floori(p.x / manifest.cell), floori(-p.z / manifest.cell)]


func reset_to(id):
	spawn_started = Time.get_ticks_msec()
	spawn_progress = 0
	spawn_frames = 0
	var lane = roads.lanes[id]
	spawn_point = lane.a.lerp(lane.b, .46)
	car.freeze = true
	car.position = spawn_point + Vector3.UP * 1.2
	car.rotation = Vector3(0, atan2(lane.dir.x, lane.dir.z), 0)
	car.linear_velocity = Vector3.ZERO
	car.angular_velocity = Vector3.ZERO
	car.steering = 0.
	car.throttle = 0.
	car.pedal = 0.
	active = false
	camera_snap = true
	reset_render_pose()
	qa_lane = id
	current_lane = id
	last_position = car.position
	eye.position = car.position - car.basis.z * 7. + Vector3.UP * 3.
	eye.look_at(car.position + Vector3.UP * .8)


func set_weather(value):
	weather = value
	Daylight.apply(value, sunlight, environment)
	if liberty:
		liberty.invalidate()
		environment.tonemap_exposure = 1.14 if weather in [3, 8, 10] else 1.03
		environment.ambient_light_energy *= .84 if weather == 0 else 1.
		sunlight.shadow_normal_bias = .9
	interior.mirror_lighting(environment)
	car.grip = .74 if weather in [4, 8, 10] else (.87 if weather == 5 else 1.)
	car.lamps_on = weather >= 3
	for m in wet_materials:
		m.roughness = .33 if weather in [4, 5, 8, 10] else material_state[m]
	refresh_street_lights()
	car.update_lights()


func track_finishes():
	for key in applied_quality.keys():
		if not resident.has(key) or resident[key].get_instance_id() != applied_quality[key]:
			applied_quality.erase(key)
	for key in resident:
		var chunk = resident[key]
		if not applied_quality.has(key):
			applied_quality[key] = chunk.get_instance_id()
			for group in chunk.find_children("*", "MultiMeshInstance3D", true, false):
				var name_s = str(group.name)
				if name_s.begins_with("tree_mid") or name_s.begins_with("TreeCanopy"):
					group.multimesh.visible_instance_count = ceili(
						group.multimesh.instance_count * [.62, .82, 1., 1., 1.][preset]
					)
		if chunk.has_meta("roam_finish"):
			continue
		chunk.set_meta("roam_finish", true)
		var asphalt = chunk.find_child("asphalt", true, false)
		if asphalt is MeshInstance3D:
			var m = asphalt.mesh.surface_get_material(0)
			if m is StandardMaterial3D and not material_state.has(m):
				material_state[m] = m.roughness
				wet_materials.append(m)
				if weather in [4, 5, 8, 10]:
					m.roughness = .33
	# Streamed meshes may have distinct material instances. Retain only resident ones.
	if material_state.size() > 45:
		var retained = {}
		for key in resident:
			var node = resident[key].find_child("asphalt", true, false)
			if node is MeshInstance3D:
				var m = node.mesh.surface_get_material(0)
				if material_state.has(m):
					retained[m] = material_state[m]
		for m in material_state:
			if not retained.has(m):
				m.roughness = material_state[m]
		material_state = retained
		wet_materials = retained.keys()


func refresh_street_lights():
	var nearby = {}
	if weather in [3, 8, 9, 10]:
		var candidates = []
		var baked = false
		for key in resident:
			var chunk = resident[key]
			if not chunk.has_meta("fixture_positions"):
				continue
			baked = true
			for local in chunk.get_meta("fixture_positions"):
				var point = chunk.position + local
				if point.distance_squared_to(car.position) < 4900.:
					candidates.append(point)
		if not baked:
			for pole in roads.lamp_cells.get(roads.bucket(car.position), []):
				if pole.distance_squared_to(car.position) < 4900.:
					candidates.append(pole + Vector3.UP * 5.76)
		candidates.sort_custom(
			func(a, b):
				return a.distance_squared_to(car.position) < b.distance_squared_to(car.position)
		)
		for i in mini(candidates.size(), [4, 8, 14, 18, 24][preset]):
			var fixture = candidates[i]
			nearby[fixture] = true
			if not street_lights.has(fixture):
				var lamp = SpotLight3D.new()
				lamp.position = fixture
				lamp.rotation_degrees.x = -90
				lamp.light_color = Color("#ffd5a0")
				lamp.spot_range = 18.
				lamp.spot_angle = 71.
				lamp.spot_attenuation = 1.08
				lamp.spot_angle_attenuation = .46
				add_child(lamp)
				street_lights[fixture] = lamp
			var fade = 1. - smoothstep(47., 70., fixture.distance_to(car.position))
			street_lights[fixture].light_energy = (3. if weather == 9 else 9.5) * fade
	for fixture in street_lights.keys():
		if not nearby.has(fixture):
			street_lights[fixture].queue_free()
			street_lights.erase(fixture)


func set_graphics(value):
	preset = value
	var vp = get_viewport()
	vp.texture_mipmap_bias = [1.1, .5, 0., -.18, -.18][value]
	RenderingServer.directional_shadow_atlas_set_size([1024, 2048, 4096, 4096, 8192][value], true)
	eye.far = [280., 420., 650., 780., 780.][value]
	applied_quality.clear()
	roads.simulation_radius = [95., 125., 145., 165., 165.][value]
	adaptive = null
	if player_session or quality_benchmark:
		if preferences.graphics < 0 and value == PRESETS.size() - 1:
			adaptive = Quality.new()
		RenderingServer.viewport_set_measure_render_time(
			vp.get_viewport_rid(), adaptive != null or quality_benchmark != null
		)
	vp.scaling_3d_scale = [.65, .82, 1., 1., Quality.SCALES[-1]][value]
	vp.msaa_3d = Viewport.MSAA_DISABLED if value < 2 else Viewport.MSAA_2X
	vp.use_taa = value >= 3
	environment.ssil_enabled = value >= 3
	environment.ssil_radius = 3.0
	environment.ssil_intensity = .62
	environment.ssao_radius = 1.75
	environment.ssao_intensity = 2.12
	environment.ssao_light_affect = .14
	environment.ssr_max_steps = [16, 24, 48, 64, 96][value]
	environment.glow_enabled = value >= 2
	environment.glow_intensity = .29
	environment.glow_hdr_threshold = 1.52
	environment.ssao_enabled = value >= 2
	environment.ssr_enabled = value >= 2
	sunlight.directional_shadow_max_distance = [60., 95., 140., 200., 220.][value]
	get_viewport().mesh_lod_threshold = [2.5, 1.8, 1., .7, .45][value]


func settle_quality():
	if adaptive:
		adaptive.settle()


func measure_quality():
	var frame = render_count()
	var gpu_ms = 0.
	var vp = get_viewport()
	var scale_before = vp.scaling_3d_scale
	if frame != measured_frame:
		measured_frame = frame
		gpu_ms = RenderingServer.viewport_get_measured_render_time_gpu(vp.get_viewport_rid())
		# The measured main viewport omits the auxiliary mirror cameras.
		# Reserve 3 ms when looking through the windshield on this pilot.
		var reserve = 3. if liberty and camera_mode == 2 and gpu_ms > 0. else 0.
		if adaptive and adaptive.sample(gpu_ms + reserve):
			vp.scaling_3d_scale = adaptive.scale()
	if quality_benchmark:
		quality_benchmark.record(self, gpu_ms, scale_before)


func graphics_label():
	if adaptive:
		return "Auto · %s %d%%" % [PRESETS[preset], roundi(adaptive.scale() * 100)]
	if player_session and preferences.graphics < 0:
		return "Auto · " + PRESETS[preset]
	return PRESETS[preset]


func selected_graphics():
	return preferences.effective_graphics(player_session or quality_benchmark != null)


func apply_preferences():
	camera_mode = preferences.camera
	camera_snap = true
	set_weather(preferences.weather)
	set_graphics(2 if roam_qa else selected_graphics())
	apply_density()
	for bus in Preferences.BUSES:
		AudioServer.set_bus_volume_db(AudioServer.get_bus_index(bus), preferences.volume[bus])


func apply_density():
	roads.density = preferences.traffic
	for actor in roads.fleets:
		if actor.id >= roads.density and actor.active:
			roads.release(actor)


func restore_defaults():
	preferences = Preferences.new()
	if liberty:
		preferences.file_path = "user://liberty.cfg"
	apply_preferences()
	if car.model_name != MODELS[preferences.vehicle]:
		car.setup(directory, MODELS[preferences.vehicle])
		reset_to(current_lane)
	save_preferences()
	build_menu()


func report_stage(value):
	if not player_session and not journey and not quality_benchmark:
		return
	stage = value
	print(
		"SHERPAI_GAME ",
		(
			JSON
			. stringify(
				{
					"stage": stage,
					"elapsedMs": Time.get_ticks_msec() - started,
					"firstFrameMs": first_frame_ms,
					"vehicle": Preferences.VEHICLES[preferences.vehicle],
					"graphics": Preferences.GRAPHICS[preferences.graphics + 1],
				}
			)
		)
	)


func save_preferences():
	if player_session:
		preferences.save_file()
	report_stage(stage)


func toggle_fullscreen():
	if web_player:
		return
	var window = get_window()
	if window.mode == Window.MODE_FULLSCREEN:
		window.mode = Window.MODE_MAXIMIZED if returning_to_maximized else Window.MODE_WINDOWED
	else:
		returning_to_maximized = window.mode == Window.MODE_MAXIMIZED
		window.mode = Window.MODE_FULLSCREEN


func cycle_weather():
	set_weather((weather + 1) % WEATHERS.size())
	preferences.weather = weather
	save_preferences()


func build_menu():
	menu.roam()


func start_liberty(state):
	set_weather(state)
	preferences.weather = state
	reset_to(Liberty.APPROACH)
	set_pause(false)
	save_preferences()


func set_pause(on):
	settle_quality()
	paused = on
	if not paused:
		# Discard the old fraction so the first unpaused frame cannot step backwards.
		previous_pose = current_pose
		fps_from_ms = -1
	binding = ""
	get_tree().paused = on
	report_stage("paused" if on else ("playable" if playable_reported else "world"))
	car.throttle = 0.
	car.pedal = 0.
	car.steer_input = 0.
	menu.suspend(on)


func _input(e):
	if not menu.is_inside_tree():
		return
	if e is InputEventKey and e.pressed and not e.echo:
		if binding != "":
			if e.keycode != KEY_ESCAPE:
				if (
					not preferences.valid_key(e.keycode)
					or (
						e.keycode != preferences.controls[binding]
						and e.keycode in preferences.controls.values()
					)
				):
					menu.reserved_key()
					get_viewport().set_input_as_handled()
					return
				preferences.controls[binding] = e.keycode
				save_preferences()
			menu.controls(binding.capitalize())
			get_viewport().set_input_as_handled()
			return
		if e.keycode == KEY_F11:
			toggle_fullscreen()
			get_viewport().set_input_as_handled()
			return
		if e.keycode == KEY_ESCAPE:
			set_pause(not paused)
			get_viewport().set_input_as_handled()
			return
		if paused:
			return
		match e.keycode:
			KEY_C:
				cycle_camera()
			KEY_R:
				reset_requested = true
			KEY_L:
				car.lamps_on = not car.lamps_on
			KEY_M:
				map_panel.expanded = not map_panel.expanded
			KEY_F:
				cycle_weather()
			KEY_F3:
				get_tree().debug_navigation_hint = not get_tree().debug_navigation_hint
			KEY_BRACKETLEFT:
				car.indicator = 0 if car.indicator == 1 else 1
			KEY_BRACKETRIGHT:
				car.indicator = 0 if car.indicator == -1 else -1
			KEY_F1:
				credits.visible = not credits.visible
	elif e is InputEventJoypadButton and e.pressed:
		match e.button_index:
			JOY_BUTTON_START:
				set_pause(not paused)
			JOY_BUTTON_Y:
				if not paused:
					cycle_camera()
			JOY_BUTTON_BACK:
				if not paused:
					reset_requested = true
	elif (
		e is InputEventMouseMotion
		and not paused
		and (e.button_mask & MOUSE_BUTTON_MASK_LEFT) != 0
	):
		# Orbit keeps its own heading. Every other view uses the same drag as Driving.
		if camera_mode == 3:
			orbit -= e.relative.x * .008
		else:
			look_yaw = wrapf(look_yaw - e.relative.x * .005, -PI, PI)
		look_pitch = clampf(look_pitch + e.relative.y * .005, -1.2, 1.2)


func _unhandled_key_input(_e):
	pass


func cycle_camera():
	camera_mode = (camera_mode + 1) % CAMERAS.size()
	preferences.camera = camera_mode
	look_yaw = 0.
	look_pitch = 0.
	save_preferences()
	camera_snap = true


func drive_input():
	var pads = Input.get_connected_joypads()
	var gas = 0.
	var brake = 0.
	var stick = 0.
	if not pads.is_empty():
		gas = maxf(0., Input.get_joy_axis(pads[0], JOY_AXIS_TRIGGER_RIGHT))
		brake = maxf(0., Input.get_joy_axis(pads[0], JOY_AXIS_TRIGGER_LEFT))
		stick = -Input.get_joy_axis(pads[0], JOY_AXIS_LEFT_X)
		if absf(stick) < .12:
			stick = 0.
	car.throttle = maxf(
		gas,
		float(Input.is_key_pressed(preferences.controls.accelerate) or Input.is_key_pressed(KEY_UP))
	)
	car.pedal = maxf(
		brake,
		float(Input.is_key_pressed(preferences.controls.brake) or Input.is_key_pressed(KEY_DOWN))
	)
	car.steer_input = clampf(
		(
			stick
			+ int(Input.is_key_pressed(preferences.controls.left) or Input.is_key_pressed(KEY_LEFT))
			- int(
				Input.is_key_pressed(preferences.controls.right) or Input.is_key_pressed(KEY_RIGHT)
			)
		),
		-1,
		1
	)
	car.handbrake = (
		Input.is_key_pressed(preferences.controls.handbrake)
		or (not pads.is_empty() and Input.is_joy_button_pressed(pads[0], JOY_BUTTON_A))
	)


func next_straight(lane):
	var best = -1
	var dot = -2.
	for id in lane.next:
		var angle = lane.dir.dot(roads.lanes[int(id)].dir)
		if angle > dot:
			dot = angle
			best = int(id)
	return best


func qa_drive(dt):
	qa_clock += dt
	var l = roads.lanes[qa_lane]
	var progress = (car.position - l.a).dot(l.dir)
	var next = next_straight(l)
	if progress >= l.length - .9 and next >= 0:
		qa_lane = next
		l = roads.lanes[next]
		progress = (car.position - l.a).dot(l.dir)
	var aim = l.a + l.dir * clampf(progress + 6.5, 0, l.length)
	next = next_straight(l)
	if progress + 6.5 > l.length and next >= 0:
		var next_lane = roads.lanes[next]
		aim = next_lane.a + next_lane.dir * minf(next_lane.length, progress + 6.5 - l.length)
	var dir = car.position.direction_to(aim)
	car.steer_input = clampf(atan2(dir.dot(car.basis.x), dir.dot(car.basis.z)) * 2.7, -1, 1)
	car.throttle = .68 if car.speed < 9. else .12
	car.pedal = 0.
	var gap = INF
	for npc in roads.fleets:
		if not npc.active:
			continue
		var offset = npc.node.position - car.position
		var ahead = offset.dot(car.basis.z)
		if ahead > 0 and absf(offset.dot(car.basis.x)) < 1.9:
			gap = minf(gap, ahead - 5.2)
	if gap < car.speed * 1.1 + 2.:
		car.throttle = 0.
		car.pedal = clampf(car.speed * .28, 0., 1.)
	if qa_clock < 2.:
		car.throttle = 0.
	if qa_clock > 21. and qa_brake < 0.:
		qa_brake = absf(car.speed)
	if qa_clock > 21. and qa_clock < 24.:
		car.throttle = 0.
		car.pedal = .88 if car.speed > .2 else 0.
	if journey or quality_benchmark:
		return
	if qa_clock > qa_step * 3.4 + 2 and qa_step < 12:
		camera_mode = [0, 3, 2, 0, 1, 0, 3, 0, 2, 4, 0, 0][qa_step]
		set_weather([0, 0, 0, 0, 1, 2, 2, 3, 3, 4, 4, 0][qa_step])
		camera_snap = true
		qa_step += 1
		capture_after_frame = Engine.get_process_frames() + 3
	if absf(car.speed) < .35 and qa_clock > 28 and qa_blockage.is_empty():
		var peers = []
		for a in roads.fleets:
			if a.active and a.node.position.distance_to(car.position) < 18:
				var road = roads.lanes[a.lane]
				peers.append(
					[
						a.lane,
						a.speed,
						a.along,
						road.length,
						road.control,
						road.end,
						a.holding,
						str(a.node.position),
						str(road.dir)
					]
				)
		qa_blockage = {
			"car": str(car.position),
			"forward": str(car.basis.z),
			"peers": peers,
			"reservations": roads.reservations.duplicate(),
			"walkers": str(people.active_positions())
		}
	if qa_clock > 43. and (qa_cells.size() > 1 and km > 120. or qa_clock > 90.):
		finish_qa()


func _physics_process(dt):
	if closing or paused or directory == "":
		return
	if reset_requested:
		reset_requested = false
		reset_to(current_lane)
	if not active:
		if not resident.has(cell_key(spawn_point)):
			return
		var ground = get_world_3d().direct_space_state.intersect_ray(
			PhysicsRayQueryParameters3D.create(
				spawn_point + Vector3.UP * 2., spawn_point - Vector3.UP * 3., 1
			)
		)
		if ground.is_empty():
			return
		car.position = ground.position + Vector3.UP * .15
		car.freeze = false
		active = true
		last_position = car.position
		camera_snap = true
		reset_render_pose()
	if roam_qa or quality_benchmark or (journey and journey.driving):
		qa_drive(dt)
	else:
		drive_input()
	var ahead = car.position + car.linear_velocity * .75
	if not resident.has(cell_key(ahead)):
		car.throttle = 0.
		car.pedal = 1. if car.speed > .4 else 0.
	# A legitimate descent across the city can exceed 30 m. Detect falls
	# below the local road profile instead of below the original spawn.
	var lane = roads.lanes[current_lane]
	if (
		car.position.y < minf(lane.a.y, lane.b.y) - 30.
		or not manifest.chunks.has(cell_key(car.position))
	):
		reset_to(current_lane)
		return
	var ai_start = Time.get_ticks_usec() if profile_timing else 0
	roads.step(dt)
	people.step(dt)
	if profile_timing:
		last_ai_usec = Time.get_ticks_usec() - ai_start
	sound.step(weather in [4, 5, 8, 10], Input.is_key_pressed(preferences.controls.horn))
	sound.traffic(roads, dt)
	fx.step(car, weather, dt, preset)
	wheel_ticks += int(car.contacts >= 3)
	km += minf(2., car.position.distance_to(last_position))
	last_position = car.position
	sample_max_speed = maxf(sample_max_speed, absf(car.speed))
	qa_cells[cell_key(car.position)] = true
	previous_pose = current_pose
	current_pose = car.transform


func reset_render_pose():
	# The imported model may have a non-identity local transform. Preserve it
	# when switching vehicles and never recapture a previous frame's offset.
	if exterior_id != car.visual.get_instance_id():
		exterior_id = car.visual.get_instance_id()
		exterior_rest = car.visual.transform
	previous_pose = car.transform
	current_pose = previous_pose
	render_pose(1.)


func render_pose(fraction: float) -> Transform3D:
	# Follow the two most recent simulation poses without predicting through
	# collisions. Only the visible children move relative to the rigid body.
	var pose: Transform3D = car.transform
	var offset := Transform3D.IDENTITY
	if active and previous_pose != current_pose and fraction < 1.:
		pose = previous_pose.interpolate_with(current_pose, maxf(fraction, 0.))
		var inverse_rotation: Basis = car.basis.transposed()
		offset = Transform3D(
			inverse_rotation * pose.basis, inverse_rotation * (pose.origin - car.position)
		)
	car.visual.transform = offset * exterior_rest
	interior.transform = offset
	car.lamps.transform = offset
	return pose


func _apply_mouse_look(anchor: Vector3, eye_pos: Vector3, look_pos: Vector3, driver: bool) -> Array:
	if is_zero_approx(look_yaw) and is_zero_approx(look_pitch):
		return [eye_pos, look_pos]
	var pivot = eye_pos if driver else anchor
	var moving = look_pos if driver else eye_pos
	var offset = moving - pivot
	var distance = offset.length()
	if distance < .05:
		return [eye_pos, look_pos]
	var flat = Vector2(offset.x, offset.z).length()
	var heading = atan2(offset.x, offset.z) + look_yaw
	var elevation = atan2(offset.y, flat)
	var direction = -1. if driver else 1.
	var pitched = clampf(
		elevation + look_pitch * direction,
		-1.35 if driver else -.15,
		1.35 if driver else 1.54
	)
	look_pitch = (pitched - elevation) * direction
	var horizontal = distance * cos(pitched)
	moving = pivot + Vector3(sin(heading) * horizontal, sin(pitched) * distance, cos(heading) * horizontal)
	if driver:
		return [eye_pos, moving]
	var blend = minf(1., (absf(look_yaw) + absf(look_pitch)) * 2.)
	return [moving, look_pos.lerp(anchor, blend)]


func camera_update(dt, fraction = 1.):
	var pose := render_pose(fraction)
	var basis_car = pose.basis
	var f = basis_car.z
	var target = pose.origin + Vector3.UP * .95
	interior.visible = camera_mode == 2
	car.visual.visible = camera_mode != 2
	if interior.visible:
		interior.step(car, dt, weather)
	var desired = target - f * 6.7 + Vector3.UP * 2.45
	var aim = target + f * 3.
	match camera_mode:
		1, 2:
			var seat = Vector3(.33, 1.19, -.02) if camera_mode == 2 else Vector3(0., 1.10, 1.94)
			desired = pose * seat
			aim = desired + f * 18. - basis_car.y * (.9 if camera_mode == 2 else .15)
		3:
			desired = target + Vector3(sin(orbit) * 5.8, 1.55, cos(orbit) * 5.8)
			aim = target
		4:
			desired = target + f * 9. + basis_car.x * 4. + Vector3.UP * 1.9
			aim = target
	var adjusted = _apply_mouse_look(target, desired, aim, camera_mode in [1, 2])
	desired = adjusted[0]
	aim = adjusted[1]
	if camera_mode not in [1, 2]:
		var ray = PhysicsRayQueryParameters3D.create(target, desired, 1, [car.get_rid()])
		var hit = get_world_3d().direct_space_state.intersect_ray(ray)
		if not hit.is_empty():
			desired = hit.position + hit.normal * .22
	eye.position = (
		desired
		if camera_snap or camera_mode in [1, 2]
		else eye.position.lerp(desired, 1. - exp(-dt * 9.))
	)
	if camera_mode not in [1, 2] and not camera_snap:
		var probe = PhysicsRayQueryParameters3D.create(target, eye.position, 1, [car.get_rid()])
		var obstruction = get_world_3d().direct_space_state.intersect_ray(probe)
		if not obstruction.is_empty():
			eye.position = obstruction.position + obstruction.normal * .22
	eye.fov = camera_fov[camera_mode]
	if eye.position.distance_squared_to(aim) > .01:
		eye.look_at(aim)
	camera_snap = false


func spawn_timed_out(now: int) -> bool:
	# A fresh Metal cache can delay the first frame and the first threaded
	# scene load independently. Use the full startup budget only on launch.
	# Recovering a car in an already-running game keeps the shorter limit.
	spawn_frames += 1
	var progress = 2 if resident.has(cell_key(spawn_point)) else int(not pending.is_empty())
	if progress > spawn_progress:
		spawn_progress = progress
		if quality_benchmark:
			print("SPAWN_PROGRESS ", progress, " frame ", spawn_frames, " ms ", now - spawn_started)
	if not playable_reported:
		return now - started > 80000
	return now - spawn_started > 30000


func _process(dt):
	if closing or paused or directory == "":
		return
	travel = car.linear_velocity
	refresh()
	people.sync_tiles(resident)
	camera_update(dt, Engine.get_physics_interpolation_fraction())
	if liberty:
		liberty.lights(self)
	if not active and spawn_timed_out(Time.get_ticks_msec()):
		push_error(
			(
				"No drivable surface at %s after %d frames, loading stage %d"
				% [cell_key(spawn_point), spawn_frames, spawn_progress]
			)
		)
		report_stage("failed")
		shutdown(1)
		return
	if not playable_reported:
		var rendered = web_player.draws > 0 if web_player else Engine.get_frames_drawn() > launch_frame
		if rendered and first_frame_ms == 0:
			first_frame_ms = Time.get_ticks_msec() - started
		if active and car.contacts >= 3 and (rendered or DisplayServer.get_name() == "headless"):
			playable_reported = true
			if player_session:
				preferences.save_file()
			report_stage("playable")
	if active and playable_reported and (adaptive or quality_benchmark):
		measure_quality()
		if closing:
			return
	hud_timer -= dt
	if hud_timer <= 0:
		hud_timer = .18
		var nearest = roads.nearest(car.position, roads.nearby(car.position))
		if nearest >= 0:
			current_lane = nearest
		var gear_name = "R" if car.gear < 0 else "D%d" % car.gear
		hud.text = (
			"%s   ·   %s\n%d mph    %s    ·    %s%s%s"
			% [
				roads.lanes[current_lane].street,
				WEATHERS[weather],
				roundi(absf(car.speed) * 2.237),
				gear_name,
				CAMERAS[camera_mode],
				"    ·    Lights on" if car.lamps_on else "",
				"" if web_player else "    ·    %s fps    ·    Esc menu" % native_fps()
			]
		)
		hud.reset_size()
		var side = 370 if map_panel.expanded else 154
		map_panel.size = Vector2(side, side)
		map_panel.position = Vector2(16, get_viewport().get_visible_rect().size.y - side - 16)
		map_panel.queue_redraw()
		refresh_street_lights()
		track_finishes()
		if liberty:
			liberty.update(self)
	if roam_qa:
		if Time.get_ticks_msec() - qa_start > 150000:
			push_error("Free Roam acceptance timed out")
			get_tree().quit(2)
		if active:
			var tick = Time.get_ticks_usec()
			if last_render_tick > 0:
				frames.append((tick - last_render_tick) / 1000.)
			last_render_tick = tick
			peak_memory = maxi(peak_memory, int(Performance.get_monitor(Performance.MEMORY_STATIC)))
		if (
			"--quiet-window" in OS.get_cmdline_user_args()
			and Engine.get_frames_drawn() == last_drawn_frame
		):
			RenderingServer.force_draw(false)
		last_drawn_frame = Engine.get_frames_drawn()
		if (
			screenshot_count < qa_step
			and Engine.get_process_frames() >= capture_after_frame
			and DisplayServer.get_name() != "headless"
		):
			RenderingServer.force_draw(false)
			get_viewport().get_texture().get_image().save_png(
				output_dir.path_join("%02d.png" % screenshot_count)
			)
			screenshot_count += 1


func finish_qa():
	set_physics_process(false)
	frames.sort()
	people.latency_us.sort()
	var report = {
		"stopped_sample": qa_blockage,
		"distance_m": km,
		"max_mps": sample_max_speed,
		"wheel_contact_ticks": wheel_ticks,
		"physical_cells": qa_cells.keys(),
		"resident_peak": peak,
		"traffic_edges": roads.finished_edges,
		"red_wait_ticks": roads.stopped_red,
		"pedestrian_paths": people.paths,
		"pedestrian_arrivals": people.completions,
		"animation_ticks": people.animated_steps,
		"nav_p95_usec":
		(
			people.latency_us[floori(.95 * people.latency_us.size())]
			if not people.latency_us.is_empty()
			else null
		),
		"audio_tracks": sound.tracks.size(),
		"images": screenshot_count,
		"seconds": qa_clock,
		"frame_p50_ms": frames[frames.size() / 2],
		"frame_p95_ms": frames[floori(.95 * frames.size())],
		"memory_bytes": peak_memory,
		"renderer": RenderingServer.get_video_adapter_name(),
		"viewport": str(get_viewport().get_texture().get_size())
	}
	var output = FileAccess.open(output_dir.path_join("result.json"), FileAccess.WRITE)
	output.store_string(JSON.stringify(report, "  "))
	output.close()
	print("ROAM_QA ", JSON.stringify(report))
	shutdown()


func shutdown(code = 0):
	if closing:
		return
	closing = true
	if stage != "failed":
		report_stage("exiting")
	get_tree().paused = false
	sound.stop_all()
	set_process(false)
	set_physics_process(false)
	# Allow the mixer to retire its active voices before Godot closes the device.
	var mixer_deadline = Time.get_ticks_msec() + 180
	while Time.get_ticks_msec() < mixer_deadline:
		await get_tree().process_frame
	get_tree().quit(code)
