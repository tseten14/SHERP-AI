extends SceneTree

# Requires the citywide catalog. Exercise only the ordinary keyboard input path
# and the real streamed collision shapes, without a capture or a preference save.
const OUTER_ROADS = {
	"Barton Drive": Vector3(-121, -.7, -2878),
	"Fuller Road": Vector3(3191, -9, -89),
	"South State Street": Vector3(190, 30, 3022),
	"Collingwood Drive": Vector3(-2932, 47, -45)
}
var game
var failures = []
var checks = 0
var sites = {}
var crossing = {}


func _initialize():
	call_deferred("run")


func check(ok, label):
	checks += 1
	if not ok:
		failures.append(label)
	return ok


func key(code, down):
	var event = InputEventKey.new()
	event.keycode = code
	event.pressed = down
	Input.parse_input_event(event)


func ready_at(label):
	for i in 1800:
		await physics_frame
		if game.active and game.car.contacts >= 3 and game.playable_reported:
			return check(game.resident.has(game.cell_key(game.car.position)), label + " residency")
	return check(false, label + " failed to ground")


func depart(label):
	var origin = game.car.position
	key(KEY_W, true)
	for frame in 88:
		await physics_frame
	key(KEY_W, false)
	var distance = game.car.position.distance_to(origin)
	sites[label] = [game.cell_key(origin), snappedf(distance, .01)]
	check(distance > 1. and game.car.speed > 1., label + " accelerate")
	check(game.car.contacts >= 3 and game.active, label + " contact while driving")


func lane_near(label, point):
	var candidates = game.roads.nearby(point)
	var id = game.roads.nearest(point, candidates)
	if not check(id >= 0 and game.roads.lanes[id].street == label, label + " lookup"):
		return -1
	check(candidates.size() < 1000, label + " local lane budget")
	return id


func seam():
	# Cross the northern edge of the preserved downtown on North Main.
	var id = lane_near("North Main Street", Vector3(-436.1, 14.6, -426.4))
	if id < 0:
		return
	# Isolate the join in the two road surfaces from traffic queues.
	game.roads.density = 0
	for car in game.roads.fleets:
		if car.active:
			game.roads.release(car)
	game.reset_to(id)
	if not await ready_at("North Main"):
		return
	var origin = game.car.position
	var previous = origin
	var max_jump = 0.
	var contacts = 4
	var samples = 0
	var start_time = game.spawn_started
	var pressing = false
	for frame in 1400:
		var accelerate = game.car.speed < 7.
		if pressing != accelerate:
			key(KEY_W, accelerate)
			pressing = accelerate
		await physics_frame
		var p = game.car.position
		if absf(p.z + 480.) < 8.:
			contacts = mini(contacts, game.car.contacts)
			max_jump = maxf(max_jump, absf(p.y - previous.y))
			samples += 1
		previous = p
		if p.z < -505. or game.spawn_started != start_time:
			break
	key(KEY_W, false)
	crossing = {
		"from": game.cell_key(origin),
		"to": game.cell_key(previous),
		"metres": snappedf(origin.distance_to(previous), .01),
		"samples": samples,
		"min_contacts": contacts,
		"max_vertical_step_m": snappedf(max_jump, .0001)
	}
	check(game.spawn_started == start_time, "no recovery during seam crossing")
	check(crossing.from == "-3_2" and crossing.to == "-3_3" and previous.z < -505., "seam reached")
	check(samples > 60 and contacts >= 3 and max_jump < .08, "continuous road contact")


func run():
	game = load("res://free_roam/game.tscn").instantiate()
	root.add_child(game)
	# A cold first frame can consume the old 30 s timeout while the spawn
	# scene is still loading. Recovery after launch keeps the shorter limit.
	check(not game.spawn_timed_out(game.started + 41000), "cold launch")
	check(game.spawn_timed_out(game.started + 80001), "bounded cold launch")
	game.playable_reported = true
	check(game.spawn_timed_out(game.spawn_started + 30001), "stalled recovery")
	game.playable_reported = false
	game.reset_to(game.spawn_lane)
	check(not game.player_session and not game.roam_qa, "isolated script")
	check(game.roads.lanes[game.spawn_lane].street == "South Main Street", "default spawn")
	if await ready_at("South Main Street"):
		await depart("South Main Street")
	for label in OUTER_ROADS:
		var id = lane_near(label, OUTER_ROADS[label])
		if id < 0:
			continue
		game.reset_to(id)
		if not await ready_at(label):
			continue
		check(game.car.position.distance_to(OUTER_ROADS[label]) < 6., label + " local ground")
		await depart(label)
		var reset_time = game.spawn_started
		key(KEY_R, true)
		await physics_frame
		key(KEY_R, false)
		await physics_frame
		if await ready_at(label + " reset"):
			check(
				game.spawn_started != reset_time and absf(game.car.speed) < 1., label + " key reset"
			)
			check(game.car.position.distance_to(OUTER_ROADS[label]) < 6., label + " reset location")
	await seam()
	game.reset_to(game.spawn_lane)
	if await ready_at("return"):
		check(game.cell_key(game.car.position) == "-3_1", "downtown return")
	check(game.peak <= 25 and game.pending.size() <= 3, "streaming limits")
	print(
		"ROAM_SPAWN ", checks, " checks, sites=", sites, " seam=", crossing, " failures=", failures
	)
	game.shutdown(0 if failures.is_empty() else 1)
