extends Node3D

const Motion = preload("res://free_roam/pedestrian_motion.gd")

var regions = {}
var loading = {}
var absent = {}
var crossing_index = {}
var agents = []
var directory
var map
var roads
var player
var rng = RandomNumberGenerator.new()
var budget = 0.
var completions = 0
var paths = 0
var rejected = 0
var animated_steps = 0
var latency_us = []
var lost_regions = {}


func setup(dir, city, car, street):
	directory = dir
	player = car
	roads = street
	rng.seed = 418
	map = get_world_3d().navigation_map
	NavigationServer3D.map_set_cell_height(map, .125)
	var network = JSON.parse_string(FileAccess.get_file_as_string(city.path_join("network.json")))
	for e in network.edges:
		if not e.crossing:
			continue
		var a = network.nodes[e.a]
		var b = network.nodes[e.b]
		var from = Vector2(a[0], -a[1])
		var to = Vector2(b[0], -b[1])
		if from == to:
			continue
		var segment = [from, to]
		var low = from.min(to) - Vector2.ONE * 3.
		var high = from.max(to) + Vector2.ONE * 3.
		for x in range(floori(low.x / 16.), floori(high.x / 16.) + 1):
			for z in range(floori(low.y / 16.), floori(high.y / 16.) + 1):
				var bucket = Vector2i(x, z)
				if not crossing_index.has(bucket):
					crossing_index[bucket] = []
				crossing_index[bucket].append(segment)
	var wardrobe = preload("res://free_roam/wardrobe.gd").new(dir)
	for i in 16:
		var model = AnimatableBody3D.new()
		model.sync_to_physics = false
		model.collision_layer = 4
		model.collision_mask = 2
		add_child(model)
		var rig = wardrobe.create(i)
		model.add_child(rig)
		var capsule = CapsuleShape3D.new()
		capsule.height = 1.55
		capsule.radius = .24
		var collider = CollisionShape3D.new()
		collider.shape = capsule
		collider.disabled = true
		collider.position.y = .79
		model.add_child(collider)
		model.visibility_changed.connect(
			func(): collider.set_deferred("disabled", not model.visible)
		)
		var anim = model.find_children("*", "AnimationPlayer", true, false)[0]
		for clip in ["walk", "idle"]:
			anim.get_animation(clip).loop_mode = Animation.LOOP_LINEAR
		# The supplied glance clip shifts weight and checks either side.
		# Vary it across the pool without changing the route random stream.
		var idle = "idle"
		if i % 4 in [1, 2] and anim.has_animation("look_around"):
			idle = "look_around"
			anim.get_animation(idle).loop_mode = Animation.LOOP_LINEAR
		# Evaluate skeletons on the simulation clock. Initial phases use the pool
		# index so presentation never draws from the routing RNG.
		anim.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_MANUAL
		var idle_time = fposmod(i * .618034, 1.) * anim.get_animation(idle).length
		var idle_rate = .88 + (i * 7 % 13) * .02
		anim.play(idle, 0., idle_rate)
		# The first distant update can be four ticks away. Hide the bind pose.
		anim.seek(idle_time, true)
		model.hide()
		agents.append(
			{
				"node": model,
				"anim": anim,
				"rig": rig,
				"motion": Motion.new(rig),
				"idle_clip": idle,
				"base_yaw": rig.rotation.y,
				"heading": 0.,
				"orient": true,
				"idle_time": idle_time,
				"idle_rate": idle_rate,
				"walk_time": fposmod(i * .381966, 1.) * anim.get_animation("walk").length,
				"pose_dt": 0.,
				"pose_tick": i,
				"path": PackedVector3Array(),
				"step": 0,
				"wait": 0.,
				"speed": .95 + .05 * (i % 10),
				"walking": false,
				"blocked_for": 0.,
				"id": i
			}
		)


func sync_tiles(resident):
	for key in regions.keys():
		if resident.has(key):
			continue
		regions[key].queue_free()
		regions.erase(key)
		lost_regions[key] = true
	for key in loading.keys():
		var path = loading[key]
		var state = ResourceLoader.load_threaded_get_status(path)
		if state == ResourceLoader.THREAD_LOAD_IN_PROGRESS:
			continue
		loading.erase(key)
		if state != ResourceLoader.THREAD_LOAD_LOADED:
			push_error("Navigation resource failed: " + path)
			absent[key] = true
			continue
		var mesh = ResourceLoader.load_threaded_get(path)
		if not resident.has(key):
			continue
		var region = NavigationRegion3D.new()
		region.navigation_mesh = mesh
		region.position = resident[key].position
		add_child(region)
		regions[key] = region
	for key in resident:
		if (
			key.ends_with("-far")
			or regions.has(key)
			or loading.has(key)
			or absent.has(key)
			or loading.size() >= 2
		):
			continue
		var path = directory.path_join(key + ".res")
		if not ResourceLoader.exists(path):
			absent[key] = true
		elif ResourceLoader.load_threaded_request(path) == OK:
			loading[key] = path


func _exit_tree():
	for path in loading.values():
		ResourceLoader.load_threaded_get(path)
	loading.clear()


func active_positions():
	var out = []
	for a in agents:
		if a.node.visible:
			out.append(a.node.position)
	return out


func walking(a, enabled):
	if enabled == a.walking:
		return
	# Resume each loop from its own phase when crossing, yielding or waiting.
	var phase = a.anim.current_animation_position + a.pose_dt * a.anim.get_playing_speed()
	a["walk_time" if a.walking else "idle_time"] = fposmod(phase, a.anim.current_animation_length)
	a.pose_dt = 0.
	a.walking = enabled
	var rate = a.speed / a.motion.stride if enabled else a.idle_rate
	a.anim.play("walk" if enabled else a.idle_clip, .22, rate)
	a.anim.seek(a.walk_time if enabled else a.idle_time, false)


func _pose(a, dt, distance_sq):
	# Stagger evaluation across actors. Advance the full elapsed time so
	# changing distance never slows a stride or restarts a blend.
	a.pose_tick += 1
	if distance_sq >= 10000.:
		return false
	a.pose_dt += dt
	var cadence = 1 if distance_sq < 24. * 24. else (2 if distance_sq < 52. * 52. else 4)
	if a.pose_tick % cadence != 0:
		return false
	a.anim.advance(a.pose_dt)
	if player != null:
		a.motion.align_to_ground(a, a.pose_dt, distance_sq)
	a.pose_dt = 0.
	return true


func _face(a, direction, dt):
	# Turn the visual child only. The collision body keeps its original transform.
	var target = atan2(direction.x, direction.z)
	# Start the visual turn just before the waypoint. The route and
	# collision orientation still follow the current segment exactly.
	if a.step + 1 < a.path.size():
		var corner = a.path[a.step]
		var next = corner.direction_to(a.path[a.step + 1])
		var advance = 1. - smoothstep(.06, .5, a.node.position.distance_to(corner))
		target += clampf(angle_difference(target, atan2(next.x, next.z)), -1.3, 1.3) * .48 * advance
	if a.orient:
		a.heading = target
		a.orient = false
	else:
		var delta = angle_difference(a.heading, target) * (1. - exp(-dt * 10.))
		a.heading = wrapf(a.heading + clampf(delta, -dt * 5., dt * 5.), -PI, PI)
	a.rig.rotation.y = a.base_yaw + angle_difference(a.node.rotation.y, a.heading)


static func route_to(map_id, start, destination):
	var goal = NavigationServer3D.map_get_closest_point(map_id, destination)
	if goal.distance_squared_to(destination) > 1.:
		return PackedVector3Array()
	# The default search budget can expire again while finding a fallback
	# on the disconnected Church sidewalks. Bound the search and still
	# reject partial routes. Only the streamed navigation regions participate.
	var options = NavigationPathQueryParameters3D.new()
	options.map = map_id
	options.start_position = start
	options.target_position = goal
	options.metadata_flags = 0
	options.path_search_max_polygons = 16384
	var result = NavigationPathQueryResult3D.new()
	NavigationServer3D.query_path(options, result)
	var path = result.path
	if path.size() < 2 or path[-1].distance_to(goal) > 1.:
		return PackedVector3Array()
	return path


func plan(a):
	var p = player.position
	var fresh = not a.node.visible
	if fresh:
		var sample = p + Vector3(rng.randf_range(-60, 60), 0, rng.randf_range(-60, 60))
		p = NavigationServer3D.map_get_closest_point(map, sample)
		if p.distance_to(sample) > 13 or p.distance_to(player.position) < 6:
			return
		if (
			roads.elapsed > 4
			and get_viewport().get_camera_3d().is_position_in_frustum(p)
			and p.distance_to(player.position) < 35
		):
			return
	else:
		p = a.node.position
	var target = p + Vector3(rng.randf_range(-22, 22), 0, rng.randf_range(-22, 22))
	target = NavigationServer3D.map_get_closest_point(map, target)
	if target.distance_to(p) < 5:
		return
	var t = Time.get_ticks_usec()
	var path = route_to(map, p, target)
	latency_us.append(Time.get_ticks_usec() - t)
	if latency_us.size() > 512:
		latency_us.pop_front()
	if path.is_empty():
		rejected += 1
		return
	paths += 1
	a.path = path
	a.step = 1
	a.node.position = path[0]
	if fresh:
		a.orient = true
		a.motion.align_to_ground(a, 0., INF)
	a.node.show()


func step(dt):
	if regions.is_empty() or NavigationServer3D.map_get_iteration_id(map) == 0:
		return
	if not lost_regions.is_empty():
		for a in agents:
			for point in a.path:
				var tile = "%d_%d" % [floori(point.x / 160.), floori(-point.z / 160.)]
				if lost_regions.has(tile):
					a.path = PackedVector3Array()
					break
		lost_regions.clear()
	budget += dt
	if budget > .12:
		budget = 0.
		for a in agents:
			if a.path.is_empty() and a.wait <= 0:
				plan(a)
				if a.path.is_empty():
					a.wait = .35
				break
	for a in agents:
		a.wait -= dt
		if not a.node.visible:
			continue
		var p = a.node.position
		if p.distance_to(player.position) > 138:
			a.node.hide()
			a.path = PackedVector3Array()
			walking(a, false)
			continue
		var distance_sq = p.distance_squared_to(player.position)
		if a.path.is_empty() or a.wait > 0:
			walking(a, false)
			_pose(a, dt, distance_sq)
			continue
		var dir = p.direction_to(a.path[a.step])
		var blocked = false
		for b in agents:
			if b.id >= a.id or not b.node.visible:
				continue
			var delta = b.node.position - p
			if delta.length_squared() < .55 and delta.dot(dir) > .1:
				blocked = true
		var to_car = player.position - p
		if (
			to_car.length() < 3.5
			or (
				player.linear_velocity.length() > 1
				and (to_car + player.linear_velocity * .7).length() < 3
			)
		):
			blocked = true
		for v in roads.fleets:
			if not v.active or v.node.position.distance_squared_to(p) > 64.:
				continue
			# A walker may pass a stopped car along its side. Use its actual box
			# plus capsule clearance and sweep the nose for moving traffic.
			var relative = v.node.to_local(p + dir * minf(.35, a.speed * .25))
			if (
				absf(relative.y) < 1.8
				and absf(relative.x) < 1.24
				and relative.z > -2.55
				and relative.z < 2.55 + v.speed * .45
			):
				blocked = true
		if not blocked:
			var control = roads.near_control(p, 14.)
			if control != "" and not roads.walk_signal(control):
				var point = Vector2(p.x, p.z)
				var next = point + Vector2(dir.x, dir.z) * .8
				for crossing in crossing_index.get(
					Vector2i(floori(point.x / 16.), floori(point.y / 16.)), []
				):
					if point.distance_squared_to(crossing[0]) > 550 or crossing[0] == crossing[1]:
						continue
					var d = (
						Geometry2D
						. get_closest_point_to_segment(point, crossing[0], crossing[1])
						. distance_to(point)
					)
					if (
						d > 1.2
						and (
							(
								Geometry2D
								. get_closest_point_to_segment(next, crossing[0], crossing[1])
								. distance_to(next)
							)
							<= 1.2
						)
					):
						blocked = true
		walking(a, not blocked)
		if blocked:
			_pose(a, dt, distance_sq)
			a.blocked_for += dt
			if a.blocked_for > 5. and roads.near_control(p, 15.) == "":
				a.path = PackedVector3Array()
				a.blocked_for = 0.
				a.wait = .5
			continue
		a.blocked_for = 0.
		a.node.position = p.move_toward(a.path[a.step], dt * a.speed)
		a.node.rotation.y = lerp_angle(a.node.rotation.y, atan2(dir.x, dir.z), 1. - exp(-dt * 6.))
		_face(a, dir, dt)
		_pose(a, dt, distance_sq)
		animated_steps += int(a.anim.is_playing())
		if a.node.position.distance_to(a.path[a.step]) < .08:
			a.step += 1
			if a.step >= a.path.size():
				completions += 1
				a.path = PackedVector3Array()
				a.wait = rng.randf_range(.4, 2.3)
