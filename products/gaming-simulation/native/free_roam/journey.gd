extends Node

# Only the trusted, local acceptance runner sets these flags. It starts the
# normal game scene and uses its real menu actions, steering model and Jolt car.
var driving = "--journey-qa" in OS.get_cmdline_user_args()
var waiting_for_browser = "--journey-hold" in OS.get_cmdline_user_args()
var release_path = OS.get_environment("SHERPAI_GAME_DATA").path_join("finish-journey")
var game
var playable_at = 0
var paused = false
var resumed = false
var changed_graphics = false
var changed_camera = false
var reset_sent = false
var reset = false
var entered_fullscreen = false
var fullscreen = null
var stops = {}
var walker_positions = {}
var crossed = {}
var approached_red = false
var desktop = DisplayServer.get_name() != "headless"


func _ready():
	game = get_parent()
	process_mode = Node.PROCESS_MODE_ALWAYS


func press_key(code):
	var key = InputEventKey.new()
	key.keycode = code
	key.pressed = true
	get_viewport().push_input(key, true)
	key = key.duplicate()
	key.pressed = false
	get_viewport().push_input(key, true)


func activate_button(prefix):
	for item in game.choices.get_children():
		if item is Button and item.text.begins_with(prefix):
			item.pressed.emit()
			return true
	return false


func observe_signals():
	var roads = game.roads
	for actor in roads.fleets:
		if not actor.active or actor.speed > .25 or not roads.approaches.has(actor.lane):
			continue
		var rule = roads.approaches[actor.lane]
		if rule.control != "traffic_signals" or roads.light(rule.end, rule.dir) != 2:
			continue
		if absf(rule.metres - actor.along - rule.setback) < 2.:
			stops[[actor.id, rule.end]] = true
	var approach = roads.approaches.get(game.qa_lane)
	if (
		approach
		and approach.control == "traffic_signals"
		and roads.light(approach.end, approach.dir) == 2
	):
		var lane = roads.lanes[game.qa_lane]
		var distance = approach.metres - (game.car.position - lane.a).dot(lane.dir)
		if distance > 0 and distance < 30:
			approached_red = true


func observe_crossings():
	for person in game.people.agents:
		if not person.walking or not person.node.visible:
			walker_positions.erase(person.id)
			continue
		var pos = person.node.position
		var p = Vector2(pos.x, pos.z)
		var start = walker_positions.get(person.id)
		if start and absf((p - start.point).dot(start.direction)) >= 2.5:
			var nearest = Geometry2D.get_closest_point_to_segment(p, start.a, start.b)
			if nearest.distance_to(p) <= 1.1:
				crossed[[person.id, start.a, start.b]] = true
		if (
			start
			and Geometry2D.get_closest_point_to_segment(p, start.a, start.b).distance_to(p) < 1.1
		):
			continue
		walker_positions.erase(person.id)
		var bucket = Vector2i(floori(p.x / 16.), floori(p.y / 16.))
		for segment in game.people.crossing_index.get(bucket, []):
			var a = segment[0]
			var b = segment[1]
			if a.distance_to(b) < 3.:
				continue
			if Geometry2D.get_closest_point_to_segment(p, a, b).distance_to(p) < .9:
				walker_positions[person.id] = {
					"point": p, "direction": a.direction_to(b), "a": a, "b": b
				}
				break


func _physics_process(_dt):
	if not driving or not game.active or game.paused:
		return
	observe_signals()
	observe_crossings()
	if reset_sent and not game.reset_requested and not reset:
		reset = game.car.position.distance_to(game.spawn_point) < .8 and absf(game.car.speed) < 1.


func _process(_dt):
	if game.closing or not game.playable_reported:
		return
	var now = Time.get_ticks_msec()
	if playable_at == 0:
		playable_at = now
	if not driving:
		if waiting_for_browser:
			if now - playable_at > 90000:
				finish(false)
			elif FileAccess.file_exists(release_path):
				finish(true)
		elif now - playable_at >= 2000:
			finish(true)
		return
	var elapsed = game.qa_clock
	if elapsed > 4. and not paused:
		press_key(KEY_ESCAPE)
		paused = game.paused and game.menu.visible
		if not paused:
			finish(false)
			return
		var start_preset = game.preset
		activate_button("Graphics")
		changed_graphics = game.preset != start_preset
		for i in 3:
			activate_button("Graphics")
		return
	if paused and not resumed:
		activate_button("Resume driving")
		resumed = not game.paused and not game.menu.visible
		var previous = game.camera_mode
		press_key(KEY_C)
		changed_camera = game.camera_mode != previous
		press_key(KEY_R)
		reset_sent = game.reset_requested
		if desktop:
			press_key(KEY_F11)
		return
	if (
		desktop
		and resumed
		and not entered_fullscreen
		and get_window().mode == Window.MODE_FULLSCREEN
	):
		entered_fullscreen = true
	if desktop and elapsed > 8. and entered_fullscreen and fullscreen == null:
		press_key(KEY_F11)
		fullscreen = false
	if (
		desktop
		and entered_fullscreen
		and fullscreen == false
		and get_window().mode != Window.MODE_FULLSCREEN
	):
		fullscreen = true
	if now - playable_at > 150000:
		finish(false)
		return
	if elapsed >= 43.:
		var complete = paused and resumed and reset and changed_camera and changed_graphics
		complete = complete and (not desktop or fullscreen == true)
		complete = complete and game.qa_cells.size() > 1 and game.km > 100.
		complete = complete and approached_red and not stops.is_empty() and not crossed.is_empty()
		complete = complete and game.people.completions > 0 and game.roads.finished_edges > 0
		if complete or elapsed >= 72.:
			finish(complete)


func finish(passed):
	set_process(false)
	set_physics_process(false)
	print(
		"SHERPAI_JOURNEY ",
		(
			JSON
			. stringify(
				{
					"passed": passed,
					"paused": paused,
					"resumed": resumed,
					"reset": reset,
					"camera": changed_camera,
					"graphics": changed_graphics,
					"fullscreen": fullscreen,
					"distanceM": game.km,
					"cells": game.qa_cells.size(),
					"approachedRed": approached_red,
					"redStops": stops.size(),
					"crossings": crossed.size(),
					"arrivals": game.people.completions,
					"laneTransitions": game.roads.finished_edges,
					"staticBytes": int(Performance.get_monitor(Performance.MEMORY_STATIC)),
				}
			)
		)
	)
	if not passed:
		game.shutdown(1)
		return
	press_key(KEY_ESCAPE)
	if not activate_button("Exit to SherpAI"):
		game.shutdown(1)
