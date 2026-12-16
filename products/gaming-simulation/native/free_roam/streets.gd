extends Node3D

var lanes = []
var cells = {}
var intersections = {}
var approaches = {}
var widths = {}
var fixtures = {}
var control_cells = {}
var fixture_cells = {}
const CONTROL_RADIUS = 15.
const FIXTURE_RADIUS = 120.
var lamp_cells = {}
var cached_bucket
var cached_lanes = []
var parallel_lanes = {}
var signal_mesh = SphereMesh.new()
var signal_materials = []
var active_signals = {}
var models = []
var distant_models = []
var fleets = []
var density = 8
var simulation_radius = 145.
var timer = 0.
var elapsed = 0.
var serial = 0
var finished_edges = 0
var stopped_red = 0
var yielded = 0
var merges = 0
var player
var crowd
var reservations = {}


func vector(a):
	return Vector3(a[0], a[1], a[2])


func bucket(p):
	return Vector2i(floori(p.x / 64.), floori(p.z / 64.))


# The city graph is resident, but the original per-lane JSON dictionaries and
# arrays are not. The builder emits consecutive ordinals for each travel direction.
class Lane:
	var a: Vector3
	var b: Vector3
	var dir: Vector3
	var length: float
	var next: PackedInt32Array
	var street: StringName
	var limit: float
	var end: String
	var control: StringName
	var ordinal: int
	var parallel: Vector2i


func append_lane(row):
	var id = lanes.size()
	var lane = Lane.new()
	lane.a = vector(row.a)
	lane.b = vector(row.b)
	lane.length = lane.a.distance_to(lane.b)
	lane.dir = (lane.b - lane.a).normalized()
	lane.next = PackedInt32Array(row.next)
	lane.street = row.street
	lane.limit = row.limit
	lane.end = row.end
	lane.control = row.control
	lane.ordinal = int(row.ordinal)
	# Only roads with side-by-side lanes need a lane-change lookup.
	lane.parallel = Vector2i(
		int(row.edge),
		int(lane.dir.x > 0 if absf(lane.dir.x) > absf(lane.dir.z) else lane.dir.z > 0)
	)
	if lane.ordinal > 0:
		if id == 0 or lanes[-1].parallel != lane.parallel or lanes[-1].ordinal != lane.ordinal - 1:
			return false
		if lane.ordinal == 1:
			parallel_lanes[lane.parallel] = [id - 1]
		parallel_lanes[lane.parallel].append(id)
	if lane.control == &"traffic_signals":
		intersections[lane.end] = lane.b
	if lane.control == &"traffic_signals" or lane.control == &"stop":
		widths[lane.end] = maxf(widths.get(lane.end, 0.), row.get("width", 6.3))
	var slices = maxi(1, ceili(lane.length / 45.))
	for n in slices + 1:
		var k = bucket(lane.a.lerp(lane.b, float(n) / slices))
		if not cells.has(k):
			cells[k] = []
		if cells[k].is_empty() or cells[k][-1] != id:
			cells[k].append(id)
	lanes.append(lane)
	return true


func read_roads(path):
	var source = FileAccess.open(path, FileAccess.READ)
	if not source:
		return -1
	var first = source.get_line()
	var spawn = -1
	if first.ends_with('"lanes":['):
		# City catalogs are regular JSON with a header, one lane per line and
		# a final ]}. Read bounded batches, splitting at newlines so a UTF-8
		# character in a street name cannot straddle two records.
		var header = JSON.parse_string(first + "]}")
		if not header is Dictionary or not header.has("spawn"):
			return -1
		spawn = int(header.spawn)
		var length = source.get_length()
		while source.get_position() < length:
			var data = source.get_buffer(64 * 1024)
			if source.get_position() < length:
				var newline = data.rfind(10)
				if newline < 0:
					return -1
				source.seek(source.get_position() - data.size() + newline + 1)
				data.resize(newline)
			var text = data.get_string_from_utf8().strip_edges()
			if source.get_position() == length:
				if not text.ends_with("]}"):
					return -1
				text = text.trim_suffix("]}")
			var block = JSON.parse_string("[" + text.trim_suffix(",") + "]")
			if not block is Array:
				return -1
			for row in block:
				if not row is Dictionary or not append_lane(row):
					return -1
	else:
		# The original pilot is stored on one line.
		var catalog = JSON.parse_string(first)
		if not catalog is Dictionary or not catalog.get("lanes") is Array:
			return -1
		spawn = int(catalog.get("spawn", -1))
		for row in catalog.lanes:
			if not append_lane(row):
				return -1
	if spawn < 0 or spawn >= lanes.size():
		return -1
	build_approaches()
	widths.clear()
	return spawn


func setup(dir, city, car, people):
	player = car
	crowd = people
	var spawn = read_roads(dir.path_join("roads.json"))
	if spawn < 0:
		return -1
	for kind in ["sedan-detail", "suv", "pickup"]:
		models.append(load(dir.path_join(kind + ".scn")))
		distant_models.append(load(dir.path_join(kind + "-far.scn")))
	var furniture = JSON.parse_string(
		FileAccess.get_file_as_string(city.path_join("furniture.json"))
	)
	for key in furniture:
		var tile = key.split("_")
		for f in furniture[key]:
			var pole = vector(f.position) + Vector3(float(tile[0]) * 160, 0, -float(tile[1]) * 160)
			if f.kind == "street_lamp":
				index_radius(lamp_cells, pole, pole, 70.)
			if not f.mast:
				continue
			var frame = (
				Transform3D(Basis(Vector3.UP, f.yaw), pole)
				. translated_local(Vector3(.73, 5.24, 4.23))
				. rotated_local(Vector3.UP, PI / 2)
			)
			var id = str(f.source).trim_prefix("node/")
			if not intersections.has(id):
				continue
			fixtures[id] = frame
	index_signals()
	signal_mesh.radius = .112
	signal_mesh.height = .224
	signal_mesh.radial_segments = 10
	signal_mesh.rings = 4
	for color in [Color("#5af288"), Color("#ffbc29"), Color("#ff3025")]:
		var m = StandardMaterial3D.new()
		m.albedo_color = color
		m.emission_enabled = true
		m.emission = color
		m.emission_energy_multiplier = 2.
		signal_materials.append(m)
	for i in 18:
		var actor = AnimatableBody3D.new()
		actor.sync_to_physics = false
		actor.collision_layer = 4
		actor.collision_mask = 2
		var shape = CollisionShape3D.new()
		var box = BoxShape3D.new()
		box.size = Vector3(1.72, 1.16, 4.32)
		shape.shape = box
		shape.position.y = .81
		actor.add_child(shape)
		var near_model = models[i % models.size()].instantiate()
		var far_model = distant_models[i % models.size()].instantiate()
		actor.add_child(near_model)
		actor.add_child(far_model)
		for mesh in near_model.find_children("*", "MeshInstance3D", true, false):
			mesh.visibility_range_end = 58.
		for mesh in far_model.find_children("*", "MeshInstance3D", true, false):
			mesh.visibility_range_begin = 58.
		actor.visible = false
		shape.disabled = true
		add_child(actor)
		var wheels = []
		for wheel in near_model.find_children("wheel_*", "Node3D", true, false):
			wheels.append(wheel)
		fleets.append(
			{
				"wheels": wheels,
				"node": actor,
				"shape": shape,
				"active": false,
				"lane": 0,
				"along": 0.,
				"speed": 0.,
				"wait": 0.,
				"id": i,
				"prev": Vector3.ZERO,
				"stop_done": "",
				"turn": 0,
				"holding": "",
				"held": 0.,
				"change": 0.,
				"shift_offset": Vector3.ZERO,
				"cooldown": 0.
			}
		)
	return spawn


func nearby(p):
	var k = bucket(p)
	if cached_bucket == k:
		return cached_lanes
	var out = {}
	for x in range(-2, 3):
		for z in range(-2, 3):
			for id in cells.get(k + Vector2i(x, z), []):
				out[id] = true
	cached_bucket = k
	cached_lanes = out.keys()
	cached_lanes.make_read_only()
	return cached_lanes


func nearest(p, ids):
	var best = -1
	var distance = INF
	for i in ids:
		var l = lanes[i]
		var q = Geometry3D.get_closest_point_to_segment(p, l.a, l.b)
		if q.distance_squared_to(p) < distance:
			distance = q.distance_squared_to(p)
			best = i
	return best


# Synthetic two-axis cycle with amber, all-red clearance and an exclusive walk phase.
func light(id, dir):
	var t = fposmod(elapsed + float(str(id).hash() % 14), 38.)
	if absf(dir.x) > absf(dir.z):
		t = fposmod(t - 15., 38.)
	if t < 11.:
		return 0
	if t < 14.:
		return 1
	return 2


func walk_signal(id):
	return fposmod(elapsed + float(str(id).hash() % 14), 38.) >= 30.


# Index the cells whose observers could be within range of this control.
# Preserving insertion order keeps an exact tie on the original signal.
func index_radius(grid, id, point, radius):
	var low = bucket(point - Vector3.ONE * radius)
	var high = bucket(point + Vector3.ONE * radius)
	for x in range(low.x, high.x + 1):
		for z in range(low.y, high.y + 1):
			var k = Vector2i(x, z)
			if not grid.has(k):
				grid[k] = []
			grid[k].append(id)


func index_signals():
	control_cells.clear()
	fixture_cells.clear()
	for id in intersections:
		index_radius(control_cells, id, intersections[id], CONTROL_RADIUS)
	for id in fixtures:
		index_radius(fixture_cells, id, fixtures[id].origin, FIXTURE_RADIUS)


func near_control(p, radius):
	var best = ""
	if radius <= 0.:
		return best
	var limit = radius * radius
	var candidates = control_cells.get(bucket(p), []) if radius <= CONTROL_RADIUS else intersections
	for id in candidates:
		var d = intersections[id].distance_squared_to(p)
		if d < limit:
			limit = d
			best = id
	return best


func refresh_lights():
	var max_sq = FIXTURE_RADIUS * FIXTURE_RADIUS
	var position_now = player.position
	# Retire stale lenses even after a reset jumps completely beyond the old cells.
	for id in active_signals.keys():
		if fixtures[id].origin.distance_squared_to(position_now) > max_sq:
			for lens in active_signals[id]:
				lens.queue_free()
			active_signals.erase(id)
	for id in fixture_cells.get(bucket(position_now), []):
		var frame = fixtures[id]
		if frame.origin.distance_squared_to(position_now) > max_sq:
			continue
		var state = light(id, frame.basis.z)
		if not active_signals.has(id):
			active_signals[id] = []
			for side in [-1, 1]:
				var lens = MeshInstance3D.new()
				lens.mesh = signal_mesh
				add_child(lens)
				active_signals[id].append(lens)
		for i in 2:
			var lens = active_signals[id][i]
			lens.material_override = signal_materials[state]
			lens.transform = (
				frame
				. translated_local(Vector3(0, (state - 1) * .3, .201 * (2 * i - 1)))
				. scaled_local(Vector3(1, 1, .45))
			)


func build_approaches():
	for id in lanes.size():
		var lane = lanes[id]
		var metres = lane.length
		for n in 12:
			if lane.control in ["traffic_signals", "stop"]:
				var setback = widths.get(lane.end, 6.3) * .5 + 3.
				approaches[id] = {
					"end": lane.end,
					"control": lane.control,
					"dir": lane.dir,
					"metres": metres,
					"setback": setback
				}
				break
			if metres > 30. or lane.next.is_empty():
				break
			var best = -1
			var straight = .92
			for candidate in lane.next:
				var next = lanes[int(candidate)]
				var alignment = lane.dir.dot(next.dir)
				if alignment > straight:
					straight = alignment
					best = int(candidate)
			if best < 0:
				break
			lane = lanes[best]
			metres += lane.length


func populate():
	var local = nearby(player.position)
	for a in fleets:
		if a.active:
			if a.node.position.distance_to(player.position) > simulation_radius + 36:
				release(a)
			continue
		if local.is_empty() or a.id >= density:
			continue
		for n in 20:
			serial += 1
			var id = local[(serial * 79 + a.id * 17) % local.size()]
			var l = lanes[id]
			var point = l.a.lerp(l.b, .45)
			var distance = point.distance_to(player.position)
			if distance < 24 or distance > simulation_radius or l.length < 7 or l.next.is_empty():
				continue
			if (
				elapsed > 2
				and distance < 90
				and get_viewport().get_camera_3d().is_position_in_frustum(point)
			):
				continue
			var approach = approaches.get(id, {})
			if not approach.is_empty() and approach.metres - l.length * .45 < approach.setback + 2.:
				continue
			if near_control(point, 10.) != "":
				continue
			if gap(point, a) < 8:
				continue
			a.active = true
			a.lane = id
			a.along = .45 * l.length
			a.prev = l.a
			a.speed = 2.
			a.stop_done = ""
			a.change = 0.
			a.cooldown = 2.
			a.shift_offset = Vector3.ZERO
			a.node.position = point
			a.node.rotation.y = atan2(l.dir.x, l.dir.z)
			a.node.show()
			a.shape.set_deferred("disabled", false)
			break


func release(a):
	if a.holding != "":
		reservations.erase(a.holding)
	a.holding = ""
	a.active = false
	a.node.hide()
	a.shape.set_deferred("disabled", true)


func gap(point, except):
	var d = point.distance_to(player.position)
	for a in fleets:
		if a.active and a != except:
			d = minf(d, point.distance_to(a.node.position))
	return d


func change_lane(a, l):
	if a.cooldown > 0 or a.along < 6 or l.length - a.along < maxf(10., a.speed * 3.):
		return false
	for id in parallel_lanes.get(l.parallel, []):
		var other = lanes[id]
		if id == a.lane or absi(int(other.ordinal - l.ordinal)) != 1:
			continue
		var arrival = other.a + other.dir * a.along
		var occupants = [player.position]
		for b in fleets:
			if b.active and b.id != a.id:
				occupants.append(b.node.position)
		occupants.append_array(crowd.active_positions())
		var clear = true
		var side = Vector3.UP.cross(other.dir).normalized()
		for p in occupants:
			var delta = p - arrival
			if (
				absf(delta.dot(side)) < 2.05
				and delta.dot(other.dir) > -8
				and delta.dot(other.dir) < 11
				and absf(delta.y) < 2
			):
				clear = false
				break
		if not clear:
			continue
		a.shift_offset = a.node.position - arrival
		a.change = 2.3
		a.cooldown = 7.
		a.lane = id
		a.prev = other.a
		merges += 1
		return true
	return false


func step(dt):
	elapsed += dt
	timer -= dt
	if timer <= 0:
		timer = .45
		populate()
		refresh_lights()
	var others = [player.position]
	for v in fleets:
		if v.active:
			others.append(v.node.position)
	var first_walker = others.size()
	others.append_array(crowd.active_positions())
	for a in fleets:
		if not a.active:
			continue
		a.cooldown -= dt
		var l = lanes[a.lane]
		var front = a.node.global_basis.z
		var target = minf(l.limit, 11.)
		var obstacle = INF
		for i in others.size():
			var delta = others[i] - a.node.position
			var along = delta.dot(front)
			# Width includes both bodies and clearance. A person standing beside
			# the door does not occupy the forward path of a 1.72 m wide car.
			var lateral_clearance = 1.4 if i >= first_walker else 2.05
			if (
				along > 0
				and absf(delta.dot(a.node.basis.x)) < lateral_clearance
				and absf(delta.y) < 2
			):
				obstacle = minf(obstacle, along - 4.9)
		if obstacle < 12 and change_lane(a, l):
			l = lanes[a.lane]
		if obstacle < 22:
			target = minf(target, sqrt(maxf(0., 2. * 3.3 * (obstacle - a.speed * .8))))
			yielded += 1
		var remain = l.length - a.along
		var rule = approaches.get(a.lane, {})
		var junction = rule.get("end", l.end)
		var control = rule.get("control", l.control)
		var setback = rule.get("setback", 3.6)
		var stop_distance = rule.get("metres", l.length) - a.along - setback
		var owns = a.holding == junction
		var occupied = reservations.has(junction) and reservations[junction] != a.id
		var hold = (
			not owns
			and (
				occupied
				or (control == "traffic_signals" and light(junction, rule.get("dir", l.dir)) != 0)
			)
		)
		if control == "stop" and a.stop_done != junction and not owns:
			hold = true
			if stop_distance < .65 and a.speed < .22:
				a.wait += dt
				if a.wait > 1.1:
					a.stop_done = junction
					a.wait = 0.
		if hold:
			target = minf(target, sqrt(maxf(0., 2. * 4. * stop_distance)))
			if a.speed < .3 and control == "traffic_signals":
				stopped_red += 1
		elif (
			control in ["traffic_signals", "stop"]
			and not owns
			and stop_distance < 1.
			and obstacle > 4.
		):
			if a.holding != "":
				reservations.erase(a.holding)
			reservations[junction] = a.id
			a.holding = junction
			a.held = -setback * 2.

		a.speed = move_toward(a.speed, target, (2.1 if target > a.speed else 5.5) * dt)
		var step_m = a.speed * dt
		if obstacle < INF:
			step_m = minf(step_m, maxf(0., obstacle))
		if hold:
			step_m = minf(step_m, maxf(0., stop_distance))
		a.along += step_m
		if a.holding != "":
			a.held += step_m
			if a.held > 6.:
				reservations.erase(a.holding)
				a.holding = ""
		if a.along >= l.length:
			if l.next.is_empty():
				a.along = l.length
				a.speed = 0.
				if not get_viewport().get_camera_3d().is_position_in_frustum(a.node.position):
					release(a)
				continue
			var chosen = int(l.next[(a.id + a.turn) % l.next.size()])
			a.turn += 1
			if l.next.size() > 1 and a.holding == "" and control not in ["traffic_signals", "stop"]:
				reservations[l.end] = a.id
				a.holding = l.end
				a.held = 0.
			a.prev = l.b
			a.along -= l.length
			a.lane = chosen
			l = lanes[chosen]
			finished_edges += 1
		var f = clampf(a.along / maxf(l.length, .01), 0, 1)
		var p = l.a.lerp(l.b, f)
		p = p.lerp(a.prev, clampf(1. - a.along / 5., 0, 1))
		if a.change > 0:
			a.change = maxf(0., a.change - dt)
			p += a.shift_offset * smoothstep(0., 2.3, a.change)
		var movement = p - a.node.position
		if movement.length_squared() > .000001:
			a.node.rotation.y = lerp_angle(
				a.node.rotation.y, atan2(movement.x, movement.z), 1. - exp(-dt * 7.)
			)
		if p.distance_squared_to(player.position) < 3364.:
			for wheel in a.wheels:
				wheel.rotate_object_local(Vector3.RIGHT, step_m / .35)
		a.node.position = p
