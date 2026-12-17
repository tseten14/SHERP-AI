extends SceneTree
const Streets = preload("res://free_roam/streets.gd")


class Walkers:
	extends Node
	var points = []

	func active_positions():
		return points


var streets = Streets.new()
var failures = []


func _initialize():
	call_deferred("run")


func lane(a, b, next, id, ordinal = 0):
	var forward = (b - a).normalized()
	return {
		"a": a,
		"b": b,
		"length": a.distance_to(b),
		"dir": forward,
		"next": next,
		"limit": 10.,
		"end": id,
		"control": "",
		"ordinal": ordinal,
		"parallel": id
	}


func actor(id, lane_id, pos):
	var body = Node3D.new()
	streets.add_child(body)
	var l = streets.lanes[lane_id]
	body.position = l.a + l.dir * pos
	body.rotation.y = atan2(l.dir.x, l.dir.z)
	return {
		"node": body,
		"id": id,
		"active": true,
		"lane": lane_id,
		"along": pos,
		"prev": l.a,
		"speed": 5.,
		"turn": 0,
		"holding": "",
		"held": 0.,
		"stop_done": "",
		"wait": 0.,
		"cooldown": 999.,
		"change": 0.,
		"shift_offset": Vector3.ZERO,
		"wheels": []
	}


func advance(ticks):
	for i in ticks:
		streets.step(1. / 60.)


func check(ok, label):
	if not ok:
		failures.append(label)


func run():
	root.add_child(streets)
	streets.player = Node3D.new()
	streets.add_child(streets.player)
	streets.player.position = Vector3(50, 0, 0)
	streets.crowd = Walkers.new()
	streets.add_child(streets.crowd)
	streets.timer = 99999
	streets.lanes = [
		lane(Vector3.ZERO, Vector3(0, 0, 30), [1], "junction"),
		lane(Vector3(0, 0, 30), Vector3(0, 0, 300), [], "end"),
		lane(Vector3(3, 0, 0), Vector3(3, 0, 30), [1], "junction", 1)
	]
	streets.parallel_lanes = {"junction": [0, 2], "end": [1]}
	var a = actor(0, 0, 14.)
	streets.fleets = [a]
	streets.lanes[0].control = "traffic_signals"
	streets.elapsed = 17. - float("junction".hash() % 14)
	advance(350)
	check(a.lane == 0 and a.along < 27 and a.speed < .15, "red stop line")
	streets.elapsed = 1. - float("junction".hash() % 14)
	advance(320)
	check(a.lane == 1, "green releases waiting car")
	a.lane = 0
	a.along = 10.
	a.prev = streets.lanes[0].a
	a.node.position = Vector3(0, 0, 10)
	a.speed = 4.
	streets.lanes[0].control = "stop"
	advance(600)
	check(a.stop_done == "junction" and a.lane == 1, "stop dwell and departure")
	a.lane = 0
	a.prev = Vector3.ZERO
	a.along = 3.
	a.node.position = Vector3(0, 0, 3)
	a.speed = 5.
	streets.lanes[0].control = ""
	streets.crowd.points = [Vector3(0, 0, 17)]
	advance(250)
	check(a.node.position.z < 12.2 and a.speed < .2, "pedestrian yield")
	streets.crowd.points = []
	streets.player.position = Vector3(0, 0, 18.)
	advance(90)
	check(a.node.position.z < 13.2, "vehicle following")
	a.cooldown = 0
	check(streets.change_lane(a, streets.lanes[0]), "safe adjacent lane")
	check(a.lane == 2 and a.change > 2., "gradual lateral transition")
	streets.player.position = Vector3(55, 0, 0)
	streets.reservations["junction"] = 1
	advance(400)
	check(a.lane == 2 and a.along < 27, "occupied junction")
	var curb_car = actor(1, 0, 3.)
	streets.fleets = [curb_car]
	streets.reservations.clear()
	streets.crowd.points = [Vector3(1.9, 0, 15.)]
	advance(230)
	check(curb_car.node.position.z > 15., "walker beside the car leaves the lane clear")
	print("ROAM_TRAFFIC 8 scenarios, failures=", failures)
	quit(0 if failures.is_empty() else 1)
