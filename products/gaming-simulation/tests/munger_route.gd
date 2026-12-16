extends RefCounted

# Southbound Thompson at Munger to the nearest driveable frontage of Hadley
# on Washtenaw. Directed shortest path on the installed Ann Arbor lane graph.
# Coordinates are EPSG:32617 offsets with south-positive Z, projected from
# (-83.743153, 42.27467) and (-83.73279, 42.27817) in realworld/places.ts.
const MUNGER = Vector2(-24.536094, 369.378135)
const HADLEY = Vector2(842.576336, 8.209263)
const PATH = [
	844, 846, 1751, 1753, 1755, 1757, 1759, 1761, 1763, 1765, 1767, 2343, 2341, 2339,
	2337, 554, 556, 558, 560, 562, 564, 566, 568, 570, 572, 574, 576, 578, 580, 3212,
	3214, 3216, 3218, 2202, 2199, 2196, 2377, 2375, 2373, 2371, 2369, 2367, 2365,
	1338, 1335, 1332, 1329, 1326, 1323, 2244, 2246, 2248, 2250, 2252, 2254, 2256,
	2258, 2260, 3749, 3751, 1315, 1317, 1319, 726, 1668, 1670
]
var game
var lanes = []
var offsets = []
var turns = []
var controls = []
var length = 0.
var finish = Vector3.ZERO
var index = 0
var metres = 0.
var elapsed = 0.
var done = false
var failed = false
var reason = ""
var contacts = 0
var wheels = 0
var stops = 0
var red_ticks = 0
var stationary = 0.
var wait = 0.
var max_offset = 0.
var start_km = 0.
var previous = Vector3.ZERO


func project(lane, point):
	var line = Vector2(lane.b.x - lane.a.x, lane.b.z - lane.a.z)
	var delta = point - Vector2(lane.a.x, lane.a.z)
	return lane.a.lerp(lane.b, clampf(delta.dot(line) / line.length_squared(), 0., 1.))


func setup(scene):
	game = scene
	for id in PATH:
		if id >= game.roads.lanes.size() or (lanes and id not in lanes[-1].next):
			abort_drive("Incompatible installed route")
			return
		var lane = game.roads.lanes[id]
		if lanes and lanes[-1].dir.dot(lane.dir) < .6:
			turns.append(length)
		if lanes.is_empty():
			length = -lane.a.distance_to(project(lane, MUNGER))
		lanes.append(lane)
		offsets.append(length)
		length += lane.length
		if lane.control in ["stop", "traffic_signals"]:
			var rule = game.roads.approaches[id]
			controls.append({"at": length - rule.setback, "rule": rule, "served": false})
	finish = project(lanes[-1], HADLEY)
	length -= finish.distance_to(lanes[-1].b)
	if absf(length - 1308.21) > 1. or turns.size() != 6:
		abort_drive("Unexpected route length or topology")
		return
	game.reset_to(PATH[0])
	game.spawn_point = project(lanes[0], MUNGER)
	game.car.position = game.spawn_point + Vector3.UP * 1.2
	game.last_position = game.car.position


func abort_drive(message):
	failed = true
	reason = message
	push_error(message)


func update_progress(p):
	var closest = INF
	var along = metres
	for i in range(index, mini(index + 4, lanes.size())):
		var lane = lanes[i]
		var u = clampf((p - lane.a).dot(lane.dir), 0., lane.length)
		var error = p.distance_to(lane.a + lane.dir * u)
		if error < closest:
			index = i
			closest = error
			along = offsets[i] + u
	metres = maxf(metres, minf(along, length))
	max_offset = maxf(max_offset, closest)
	if closest > 8.:
		abort_drive("Off route at lane %d" % PATH[index])


# All four approaches are eastbound. Leave the crosswalk clear while
# other approaches have traffic, then commit once past the yield point.
# Coordinates in metres come from the same local graph as PATH.
func yield_gap(x, actor):
	var p = actor.node.position
	match PATH[index]:
		578, 580: # East University
			if x < 578. and p.x < 605. and actor.lane in [3213, 392, 393, 3215]:
				return 577. - x
		3214, 3216, 3218: # Left from South University across both Church approaches.
			if x < 671. and absf(p.z - 354.) < 28. and actor.lane in [
				2194, 2195, 2197, 2198, 2200, 2201, 2383, 2381, 2379, 3219
			]:
				return 670. - x
		2248, 2250, 2252, 2254: # Traffic turning right into Washtenaw Court.
			if x < 711. and p.x > x - 1. and actor.lane in [2249, 2251, 2253, 192, 193]:
				return 710. - x
		1315, 1317, 1319, 726: # Merge on Geddes, then left onto Washtenaw.
			if x < 774. and p.x > x - 8. and actor.speed > .2 and actor.lane in [1316, 1318, 1320]:
				return 773. - x
			if x < 788. and p.x < 830. and actor.lane in [1532, 1534, 1536]:
				return 787. - x
	return INF


func clearance(car):
	var gap = length - metres
	for actor in game.roads.fleets:
		if not actor.active:
			continue
		gap = minf(gap, yield_gap(car.position.x, actor))
		var delta = actor.node.position - car.position
		var ahead = delta.dot(car.basis.z)
		if ahead <= 0. or ahead > 40. or absf(delta.y) > 3.:
			continue
		var width = 1.2 + absf(actor.node.basis.x.dot(car.basis.x)) + 2.4 * absf(actor.node.basis.z.dot(car.basis.x))
		if absf(delta.dot(car.basis.x)) < width:
			gap = minf(gap, ahead - 5.6)
	# Account for the changing forward axis through the curved Church crosswalk.
	var margin = 3.6 if PATH[index] in [1335, 1332, 1329, 1326, 1323] else 1.8
	for person in game.people.agents:
		if not person.node.visible:
			continue
		var delta = person.node.position - car.position
		var ahead = delta.dot(car.basis.z)
		if ahead > 0. and ahead < 30. and absf(delta.dot(car.basis.x)) < margin:
			gap = minf(gap, ahead - 5.2)
	return gap


func drive(dt):
	if failed or done:
		return
	var car = game.car
	if elapsed == 0.:
		previous = car.position
		start_km = game.km
	game._physics_process(dt)
	if not game.active or previous.distance_to(car.position) > 2.:
		abort_drive("Vehicle reset or discontinuity")
		return
	previous = car.position
	elapsed += dt
	contacts += int(car.get_contact_count() > 0)
	wheels += int(car.contacts >= 3)
	update_progress(car.position)
	var gap = clearance(car)
	for control in controls:
		var left = control.at - metres
		if control.served or left < -1. or left > 40.:
			continue
		var rule = control.rule
		if rule.control == "stop":
			gap = minf(gap, left)
			stationary = stationary + dt if left < 1.4 and absf(car.speed) < .35 else 0.
			if stationary >= 1.1:
				control.served = true
				stops += 1
				stationary = 0.
		elif game.roads.light(rule.end, rule.dir) != 0:
			gap = minf(gap, left)
			red_ticks += int(car.speed < .35)
		break
	var speed = lanes[index].limit
	if lanes[index].street == &"South University Avenue":
		speed = minf(speed, 10.2)
	for turn in turns:
		if turn > metres - 6.:
			speed = minf(speed, sqrt(16. + 5. * maxf(0., turn - metres - 9.)))
			break
	speed = minf(speed, sqrt(5. * maxf(0., gap - .5)))
	var look = metres + clampf(5.5 + car.speed * .28, 5.5, 9.)
	# Turn later onto Church to clear the opposing lane.
	if PATH[index] == 3218:
		look -= 1.6
	# The Church endpoint overshoots the start of Geddes by 3.6 m.
	# Look through that overlap to steer into the turn before the far curb.
	if PATH[index] in [1329, 1326, 1323]:
		look += 3.8
	var target = index
	while target + 1 < lanes.size() and look > offsets[target + 1]:
		target += 1
	var aim = lanes[target].a + lanes[target].dir * (look - offsets[target])
	var dir = car.position.direction_to(aim)
	car.steer_input = clampf(atan2(dir.dot(car.basis.x), dir.dot(car.basis.z)) * 2.3, -1., 1.)
	# Leave the game's streaming safety brake intact when the next cell is missing.
	if game.resident.has(game.cell_key(car.position + car.linear_velocity * .75)):
		car.throttle = clampf((speed - car.speed) * .55, 0., .82)
		car.pedal = clampf((car.speed - speed) * .42, 0., 1.) if car.speed > .61 else 0.
	car.handbrake = gap < 1. and car.speed < .7
	wait = wait + dt if absf(car.speed) < .15 else 0.
	if length - metres < 1. and absf(car.speed) < .35 and car.position.distance_to(finish) < 1.5:
		done = true
	elif elapsed > 300. or wait > 42.:
		abort_drive("Stalled on lane %d at %.1f m" % [PATH[index], metres])


func summary() -> Dictionary:
	var completed = 0
	for turn in turns:
		completed += int(metres > turn + 6.)
	return {
		"done": done, "failed": failed, "reason": reason, "lane": PATH[index],
		"seconds": elapsed, "metres": metres, "length": length, "driven": game.km - start_km,
		"finish_gap_m": game.car.position.distance_to(finish), "turns": completed,
		"contacts": contacts, "grounded_ticks": wheels, "max_offset_m": max_offset,
		"stops": stops, "red_ticks": red_ticks
	}
