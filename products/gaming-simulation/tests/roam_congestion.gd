extends SceneTree

# Observe three full signal cycles with zero driver input or a parked player.
var game
var ticks = 0
var fleet_peak = 0
var player_contacts = 0
var all_stopped = 0
var longest_fleet_stop = 0
var stopped = {}
var longest_individual_stop = 0
var stopped_actor_id = -1
var longest_through_stop = 0
var player_start = Vector3.ZERO
var observed_pairs = {}
var overlap_entries = 0
var initial_edges = 0
var initial_arrivals = 0


func _initialize():
	call_deferred("start")


func start():
	game = load("res://free_roam/game.tscn").instantiate()
	game.roam_qa = true
	root.add_child(game)
	game.roam_qa = false
	game.profile_timing = true
	game.roads.density = 16
	game.car.body_entered.connect(
		func(body):
			if body.get_parent() == game.roads:
				player_contacts += 1
	)
	physics_frame.connect(sample_tick)


func overlaps(a, b):
	var delta = b.global_position - a.global_position
	if absf(delta.y) > 1.16 or delta.length_squared() > 23.:
		return false
	for axis in [a.basis.x, a.basis.z, b.basis.x, b.basis.z]:
		var span = .86 * (absf(axis.dot(a.basis.x)) + absf(axis.dot(b.basis.x)))
		span += 2.16 * (absf(axis.dot(a.basis.z)) + absf(axis.dot(b.basis.z)))
		if absf(delta.dot(axis)) >= span:
			return false
	return true


func sample_tick():
	if not game.active or (ticks == 0 and game.car.contacts < 3):
		return
	if ticks == 0:
		if "--parked" in OS.get_cmdline_user_args():
			game.car.freeze = true
		player_start = game.car.position
		initial_edges = game.roads.finished_edges
		initial_arrivals = game.people.completions
	ticks += 1
	var moving = 0
	var fleet = []
	for actor in game.roads.fleets:
		if actor.active:
			fleet.append(actor)
			if actor.speed > .25:
				moving += 1
				stopped.erase(actor.id)
			else:
				stopped[actor.id] = stopped.get(actor.id, 0) + 1
				if not game.roads.lanes[actor.lane].next.is_empty():
					longest_through_stop = maxi(longest_through_stop, stopped[actor.id])
				if stopped[actor.id] > longest_individual_stop:
					longest_individual_stop = stopped[actor.id]
					stopped_actor_id = actor.id
		else:
			stopped.erase(actor.id)
	fleet_peak = maxi(fleet_peak, fleet.size())
	all_stopped = all_stopped + 1 if not fleet.is_empty() and moving == 0 else 0
	longest_fleet_stop = maxi(longest_fleet_stop, all_stopped)
	# Test the physical box dimensions at 10 Hz. Count entries once per overlap episode.
	if ticks % 6 == 0:
		var pairs = {}
		for i in fleet.size():
			for j in range(i):
				if overlaps(fleet[i].node, fleet[j].node):
					var key = Vector2i(fleet[i].id, fleet[j].id)
					pairs[key] = true
					if not observed_pairs.has(key):
						overlap_entries += 1
		observed_pairs = pairs
	if ticks == 6840:
		physics_frame.disconnect(sample_tick)
		var edges = game.roads.finished_edges - initial_edges
		var queue = {}
		if stopped_actor_id >= 0:
			var actor = game.roads.fleets[stopped_actor_id]
			var lane = game.roads.lanes[actor.lane]
			queue = {
				"street": lane.street,
				"control": lane.control,
				"lane": actor.lane,
				"remaining_m": lane.length - actor.along,
				"successors": lane.next.size(),
				"distance_to_player_m": actor.node.position.distance_to(game.car.position),
				"still_stopped": actor.active and actor.speed < .25
			}
		print(
			"CONGESTION ",
			JSON.stringify(
				{
					"seconds": ticks / 60.,
					"parked": game.car.freeze,
					"active_cars_peak": fleet_peak,
					"edges": edges,
					"pedestrian_arrivals": game.people.completions - initial_arrivals,
					"paths_issued": game.people.paths,
					"paths_rejected": game.people.rejected,
					"lane_changes": game.roads.merges,
					"through_lane_wait_max_s": longest_through_stop / 60.,
					"player_displacement_m": player_start.distance_to(game.car.position),
					"player_npc_contact_entries": player_contacts,
					"npc_box_overlap_entries": overlap_entries,
					"fleet_stop_max_s": longest_fleet_stop / 60.,
					"individual_stop_max_s": longest_individual_stop / 60.,
					"longest_wait_actor_at_end": queue
				}
			)
		)
		game.shutdown(0 if edges > 0 and fleet_peak >= 8 and game.people.paths > 0 else 1)
