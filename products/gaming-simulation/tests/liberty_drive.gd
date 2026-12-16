extends SceneTree
# Capture is fixed-time. Do not use its readback or JPEG timings as an FPS result.
var game
var lane = 2153
var out
var frame = 0
var start = 0.
var stop_ticks = 0
var wait_until = 0.
var stop_done = ""
var stationary = 0
var contacts = 0
var trace
var last_draw = -1
var movie = true
var stats
var last_tick = 0

func _initialize():
	AudioServer.set_bus_mute(0, true)
	call_deferred("run")


func run():
	var args = OS.get_cmdline_user_args()
	root.title = "SherpAI | Liberty offline replay"
	var simulation_only = DisplayServer.get_name() == "headless"
	var background = not RenderingServer.render_loop_enabled
	if background:
		root.unfocusable = true
		root.mode = Window.MODE_MINIMIZED
	out = args[0]
	movie = args.size() == 3
	if movie:
		root.content_scale_size = Vector2i(1280, 720)
		root.content_scale_mode = Window.CONTENT_SCALE_MODE_VIEWPORT
		root.content_scale_aspect = Window.CONTENT_SCALE_ASPECT_KEEP
	game = load("res://free_roam/game.tscn").instantiate()
	root.add_child(game)
	if not AudioServer.is_bus_mute(0):
		push_error("Test audio unexpectedly enabled")
		game.shutdown(1)
		return
	print("QA master muted")
	game.set_graphics(3 if movie else 4)
	if simulation_only:
		assert(not movie and args[3] == "simulation")
		Engine.max_fps = 60
	elif not movie:
		Engine.max_fps = 60
		if background:
			root.content_scale_size = Vector2i(3024,1834)
			root.content_scale_mode = Window.CONTENT_SCALE_MODE_VIEWPORT
			root.content_scale_aspect = Window.CONTENT_SCALE_ASPECT_KEEP
		else:
			root.mode = Window.MODE_MAXIMIZED
		RenderingServer.viewport_set_measure_render_time(root.get_viewport_rid(),true)
		if args[3] == "auto":
			game.adaptive = load("res://free_roam/quality.gd").new()
		else:
			root.msaa_3d = Viewport.MSAA_DISABLED
			root.use_taa = args[3] == "taa"
			root.scaling_3d_mode = {"taa":Viewport.SCALING_3D_MODE_BILINEAR,
				"metal":Viewport.SCALING_3D_MODE_METALFX_TEMPORAL,"fsr":Viewport.SCALING_3D_MODE_FSR2}[args[3]]
			root.scaling_3d_scale = 1. if args[3] == "taa" else .8
	game.set_weather(int(args[1]))
	var pedestrian = movie and args[2] == "6"
	var curb = movie and (args[2] == "5" or pedestrian)
	game.camera_mode = 0 if curb else int(args[2])
	game.reset_to(lane)
	game.hud.hide()
	game.map_panel.hide()
	game.credits.hide()
	var deadline = Time.get_ticks_msec() + 80000
	while Time.get_ticks_msec() < deadline and not game.closing:
		await process_frame
		if game.active and game.wheel_ticks > 90 and game.resident.size() >= 24:
			break
		if not simulation_only and (background or Engine.get_frames_drawn() == last_draw):
			RenderingServer.force_draw(false)
		last_draw = Engine.get_frames_drawn()
	if game.closing:
		return
	if not game.active or game.player_session or game.wheel_ticks < 90:
		print("Warmup failed ", game.active, " ", game.wheel_ticks, " ",game.resident.size())
		game.shutdown(1)
		return
	start = game.km
	trace = FileAccess.open(out.path_join("drive.csv"), FileAccess.WRITE)
	trace.store_line("frame,metres,x,y,z,mps,steer,throttle,brake,slip,contacts,lane,red,walk,agents,cells,gear,rpm,steering_rad,body_contacts,spring0_m,spring1_m,spring2_m,spring3_m")
	game.set_physics_process(false)
	physics_frame.connect(control)
	if not movie:
		await measure(args)
		return
	if curb:
		var tripod = Camera3D.new()
		game.add_child(tripod)
		tripod.position = Vector3(-467.,17.83,-99.) if pedestrian else Vector3(-465.2,17.78,-178.5)
		tripod.look_at(Vector3(-458.,17.25,-105.) if pedestrian else Vector3(-454.,17.3,-187.))
		tripod.fov = 54.
		tripod.environment = game.environment
		tripod.make_current()
	for tick in 24 * 105:
		await process_frame
		# process_frame precedes the normal camera update. Resync only the
		# rigid eye before readback. Zero dt avoids advancing the wipers twice.
		if game.camera_mode == 2:
			game.camera_update(0.)
			game.eye.force_update_transform()
			var seat = game.car.to_global(Vector3(.33,1.19,-.02))
			if game.eye.position.distance_to(seat) > .001:
				push_error("Cockpit capture drift at frame " + str(frame))
				game.shutdown(1)
				return
		RenderingServer.force_draw(false)
		if root.get_texture().get_image().save_jpg(out.path_join("%05d.jpg" % frame),.92) != OK:
			game.shutdown(1)
			return
		if frame % 96 == 0:
			print("ROUTE ",frame/24.," ",game.km-start," ",game.car.position, " ",lane)
		frame += 1
		if game.km-start > 305. or (curb and frame == 24*(16 if pedestrian else 36)):
			break
	physics_frame.disconnect(control)
	trace.close()
	print("END ",game.km-start," ",game.qa_cells," stop ticks ",stop_ticks," traffic ",game.roads.finished_edges, " contact ticks ",contacts)
	game.shutdown(0 if game.km-start > 250. or curb else 1)


func measure(args):
	var simulation_only = DisplayServer.get_name() == "headless"
	stats = FileAccess.open(out.path_join("render.csv"), FileAccess.WRITE)
	stats.store_line("seconds,frame,draws,ms,cpu,gpu,scale,cells,visited,static_mb,offscreen")
	var rid = root.get_viewport_rid()
	var size = Vector2.ZERO if simulation_only else root.get_texture().get_size()
	var begin = Time.get_ticks_usec()
	last_tick = begin
	last_draw = Engine.get_frames_drawn()
	print("SIMULATION " if simulation_only else "MEASURE ",size," mode ",root.scaling_3d_mode," ",args," ready_ms ",Time.get_ticks_msec()," driver ",RenderingServer.get_current_rendering_driver_name())
	var duration = float(args[4])
	var mixed = duration >= 600.
	var sector = 0
	var old_sector = 0
	var attached = {}
	var loads = {}
	var offscreen = 0
	var background = not RenderingServer.render_loop_enabled
	while true:
		await process_frame
		# macOS can suppress all draws for an occluded window. Continue to
		# exercise the GPU, counting these non-presenting draws separately.
		var manual = not simulation_only and (background or Engine.get_frames_drawn() == last_draw)
		if manual:
			if game.camera_mode == 2:
				game.camera_update(0.)
				game.eye.force_update_transform()
			RenderingServer.force_draw(false)
			offscreen += 1
		var now = Time.get_ticks_usec()
		var t = (now-begin)*.000001
		if simulation_only:
			t = frame/60.
		var draws = Engine.get_frames_drawn()
		var gpu = RenderingServer.viewport_get_measured_render_time_gpu(rid)
		var cpu = RenderingServer.viewport_get_measured_render_time_cpu(rid)
		stats.store_csv_line(PackedStringArray([t,frame,draws-last_draw,(now-last_tick)*.001,
			cpu,gpu,root.scaling_3d_scale,game.resident.size(),game.visited.size(),
			OS.get_static_memory_usage()/1e6,int(manual)]))
		if background and game.adaptive and draws == last_draw:
			# Non-presenting draws on Metal don't advance the window counter.
			# Feed this one measurement into the existing controller exactly once.
			game.measured_frame = -1
			game.measure_quality()
		last_draw = draws
		last_tick = now
		frame += 1
		# Count newly attached cells, including replacements and revisits.
		# Resolve their sizes only after measurement to avoid extra disk reads.
		for key in game.resident:
			var id = game.resident[key].get_instance_id()
			if attached.get(key) != id:
				attached[key] = id
				loads[key] = loads.get(key,0) + 1
		if t >= duration:
			break
		if mixed:
			sector = floori(t/75.)
			if sector != old_sector:
				old_sector = sector
				# Include real neighbourhood, river and edge workloads as distinct starts.
				var sites = [Vector3(-461.,16.,-72.),Vector3(-2932.,47.,-45.),Vector3(3191.,-9.,-89.),Vector3(-121.,-.7,-2878.)]
				var site = sites[sector%4]
				lane = 2153 if sector%4 == 0 else game.roads.nearest(site,game.roads.nearby(site))
				game.set_weather([0,9,8,4,10,1,3,8][sector%8])
				game.camera_mode = 2 if sector%3 == 1 else 0
				stop_done = ""
				stationary = 0
				wait_until = 0.
				game.reset_to(lane)
				print("SECTOR ",sector," ",game.roads.lanes[lane].street," m ",game.km)
		if not mixed and duration < 30. and frame in [260,480,715]:
			# A single readback for separate image-comparison sessions only.
			if "--sample" in args:
				root.get_texture().get_image().save_jpg(out.path_join("%04d.jpg" % frame),.98)
	physics_frame.disconnect(control)
	stats.close()
	trace.close()
	var logical_bytes = 0
	for key in loads:
		var path = game.CityPack.asset(game.data_dir,game.manifest,key + ".scn")
		var scene = FileAccess.open(path,FileAccess.READ)
		if scene:
			logical_bytes += scene.get_length() * loads[key]
		else:
			push_error("No size for " + key)
	print("LOGICAL_CELL_BYTES ",logical_bytes, " worst_attach_us ", game.worst_attach_usec," offscreen ",offscreen)
	print("END ",game.km-start," ",game.qa_cells," stop ticks ",stop_ticks," traffic ",game.roads.finished_edges, " contact ticks ",contacts)
	game.shutdown(0 if frame > 90 else 1)


func control():
	game._physics_process(1./60.)
	if not game.active:
		return
	var car = game.car
	if car.get_contact_count() > 0:
		contacts += 1
		if contacts == 1 or contacts % 300 == 0:
			for body in car.get_colliding_bodies():
				print("CONTACT frame ",frame," lane ",lane," at ",car.position,
					" against ",body.get_path()," origin ",body.global_position)
	var roads = game.roads
	var l = roads.lanes[lane]
	var along = (car.position-l.a).dot(l.dir)
	var next = game.next_straight(l)
	if along > l.length - .65 and next >= 0:
		lane = next
		l = roads.lanes[lane]
		along = (car.position-l.a).dot(l.dir)
	var lead = along + 8.
	var target = l
	var end_gap = INF
	var turn_speed = 11.
	var remaining = l.length-along
	var ahead_lane = l
	# A legal graph can end at the map edge or a dead end. Never extend
	# its tangent across the surrounding blocks just to complete a sector.
	for i in 10:
		if remaining > 33.:
			break
		var continuation = game.next_straight(ahead_lane)
		if continuation < 0:
			end_gap = remaining - 5.
			break
		var following = roads.lanes[continuation]
		if following.dir.dot(ahead_lane.dir) < .92:
			# Slow in advance of sharp changes of direction on the district
			# sweeps. Keep the straight Main Street control run unchanged.
			turn_speed = minf(turn_speed,sqrt(12.25 + 5.*maxf(0.,remaining - 9.)))
		ahead_lane = following
		remaining += ahead_lane.length
	for i in 5:
		if lead <= target.length:
			break
		var n = game.next_straight(target)
		if n < 0:
			break
		lead -= target.length
		target = roads.lanes[n]
	var dir = car.position.direction_to(target.a + target.dir*lead)
	car.steer_input = clampf(atan2(dir.dot(car.basis.x),dir.dot(car.basis.z))*2.3,-1.,1.)
	var gap = end_gap
	var rule = roads.approaches.get(lane)
	var red = rule != null and rule.control == "traffic_signals" and roads.light(rule.end,rule.dir) != 0
	if rule and rule.control == "stop" and rule.end != stop_done:
		var to_stop = rule.metres-along-rule.setback
		if to_stop > -1.:
			gap = minf(gap,to_stop)
			stationary = stationary + 1 if to_stop < 1.25 and absf(car.speed) < .3 else 0
			if stationary >= 66:
				stop_done = rule.end
				stationary = 0
	if red:
		wait_until = roads.elapsed + 1.4
	if rule and (red or roads.elapsed < wait_until):
		# The automatic camera driver previously used the junction width alone.
		# Keep the front overhang south of the measured 181 m and 282 m stripes.
		var setback = rule.setback
		if rule.end in ["62486064", "62563769"] and rule.dir.z < -.95:
			setback = maxf(setback, 14.65)
		if rule.metres-along > setback - 1.:
			gap = minf(gap, rule.metres-along-setback)
	for npc in roads.fleets:
		if npc.active:
			var offset = npc.node.position-car.position
			var ahead = offset.dot(car.basis.z)
			if absf(offset.y) > 3.:
				continue
			# Project the other car's footprint onto our lateral axis. The
			# rectangular corners can overlap even outside a two-metre strip.
			var sideways = absf(npc.node.basis.z.dot(car.basis.x))
			var width = 1.24 + absf(npc.node.basis.x.dot(car.basis.x)) + 2.6*sideways
			# Predict lateral entry by a late crossing vehicle, including a turn.
			if ahead > 0. and ahead < 22. and sideways > .32:
				for dt in [.25,.5,.75,1.,1.25,1.5]:
					var future = offset + npc.node.basis.z*npc.speed*dt
					if absf(future.dot(car.basis.x)) < 3.1 and future.dot(car.basis.z) > 0.:
						gap = minf(gap, future.dot(car.basis.z)-6.)
			if ahead > 0 and absf(offset.dot(car.basis.x)) < width:
				gap = minf(gap,ahead-6.)
	# Yield to people already in the lane and those about to enter. Stop
	# well outside their 3.5 m avoidance bubble so they can keep walking.
	for person in game.people.agents:
		if not person.node.visible:
			continue
		var offset = person.node.position-car.position
		var ahead = offset.dot(car.basis.z)
		if ahead < 0. or ahead > 29.:
			continue
		var side = offset.dot(car.basis.x)
		var travel = Vector3.ZERO
		if person.walking and person.step < person.path.size():
			travel = person.node.position.direction_to(person.path[person.step])*person.speed
		var later = side + travel.dot(car.basis.x)*clampf(ahead/maxf(car.speed,3.),.35,2.)
		if absf(side) < 1.9 or (absf(later) < 2. and absf(side) < 4.):
			gap = minf(gap,ahead-5.6)
	var speed = minf(turn_speed,sqrt(5.*maxf(0.,gap-.6)))
	car.throttle = clampf((speed-car.speed)*.55,0.,.82)
	car.pedal = clampf((car.speed-speed)*.42,0.,1.) if car.speed > .61 else 0.
	car.handbrake = gap < 1. and car.speed < .7
	stop_ticks += int(red and car.speed < .3)
	var p = car.position
	var row = PackedStringArray([
		frame,game.km-start,p.x,p.y,p.z,car.speed,car.steer_input,car.throttle,
		car.pedal,car.slip,car.contacts,lane,int(red),
		int(roads.walk_signal(roads.lanes[2135].end)),game.people.active_positions().size(),
		game.resident.size(),car.gear,car.rpm,car.steering,car.get_contact_count()
	])
	for i in 4:
		row.append(str(car.mounts[i].y + .34 - car.wheels[i].position.y))
	trace.store_csv_line(row)
