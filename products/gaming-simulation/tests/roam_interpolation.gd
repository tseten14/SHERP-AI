extends SceneTree

# Run headless with --audio-driver Dummy --fixed-fps 120. Check the real
# _process output after every frame, including frames without a physics tick.
const SEAT = Vector3(.33, 1.19, -.02)
var game
var failures = []


class Probe extends Node:
	var game
	var ticks = 0
	var samples = 0
	var intermediate = 0
	var drift = 0.
	var last_tick = -1
	var last_eye = Vector3.ZERO

	func _process(_dt):
		var tick = Engine.get_physics_frames()
		var eye = game.eye.global_position
		if last_tick == tick and eye.distance_to(last_eye) > .001:
			intermediate += 1
		ticks += int(last_tick != tick)
		samples += 1
		drift = maxf(drift, eye.distance_to(game.interior.to_global(SEAT)))
		last_eye = eye
		last_tick = tick


func _initialize():
	AudioServer.set_bus_mute(0, true)
	call_deferred("run")


func check(ok, message):
	if not ok:
		failures.append(message)


func run():
	game = load("res://free_roam/game.tscn").instantiate()
	root.add_child(game)
	var car = game.car
	var rest = car.visual.transform
	var start = car.transform
	var finish = start.translated(Vector3(.2, 0., .1)).rotated_local(Vector3.UP, .04)
	car.transform = finish
	game.current_pose = finish
	game.active = true
	game.camera_mode = 2
	var chassis = car.get_node("Chassis").global_transform
	for phase in [0., .25, .5, .75, 1.]:
		game.interior.mirror_age = -1000
		game.camera_update(1. / 120., phase)
		var pose = start.interpolate_with(finish, phase)
		check(car.transform == finish, "body moved between ticks")
		check(car.get_node("Chassis").global_transform == chassis, "collider moved between ticks")
		check(car.visual.global_transform.is_equal_approx(pose * rest), "exterior alignment")
		check(car.lamps.global_transform.is_equal_approx(pose), "lamp alignment")
		check(game.interior.global_transform.is_equal_approx(pose), "cabin alignment")
		check(game.eye.position.distance_to(pose * SEAT) < .001, "seat alignment")
		var mirror = game.interior.rear_camera.global_position
		check(mirror.distance_to(pose * Vector3(0., 1.27, -2.16)) < .001, "mirror alignment")
	game.camera_update(0.)
	check(game.eye.position.distance_to(car.to_global(SEAT)) < .001, "exact capture pose")
	game.camera_mode = 0
	game.camera_snap = true
	game.camera_update(1. / 120., .5)
	var half = start.interpolate_with(finish, .5)
	var chase = half.origin - half.basis.z * 6.7 + Vector3.UP * 3.4
	check(game.eye.position.distance_to(chase) < .001, "chase target")
	game.reset_to(game.spawn_lane)
	check(car.visual.transform == rest, "reset preserved original model transform")
	check(game.render_pose(.5) == car.transform, "reset cleared interpolation")
	car.setup(game.directory, "suv")
	rest = car.visual.transform
	game.reset_to(game.spawn_lane)
	check(car.visual.transform == rest, "new vehicle kept its own local transform")

	game.camera_mode = 2
	for i in 3500:
		await process_frame
		if game.active and game.wheel_ticks > 30:
			break
	check(game.active, "spawn")
	var event = InputEventKey.new()
	event.keycode = KEY_UP
	event.pressed = true
	Input.parse_input_event(event)
	Input.flush_buffered_events()
	var probe = Probe.new()
	probe.game = game
	probe.process_priority = 100
	root.add_child(probe)
	for i in 240:
		await process_frame
	check(Engine.physics_ticks_per_second == 60, "physics clock")
	check(probe.ticks < probe.samples, "run with --fixed-fps 120 or higher")
	check(probe.intermediate > 40, "no smooth motion between simulation ticks")
	check(probe.drift < .001, "camera drifted away from driver")
	game.set_pause(true)
	game.set_pause(false)
	check(game.render_pose(0.) == car.transform, "resume rewind")
	print("ROAM_INTERPOLATION ", probe.samples, " frames, ", probe.ticks, " ticks, ",
		probe.intermediate, " moving intermediate frames, max seat drift ", probe.drift,
		" m, failures=", failures)
	game.shutdown(0 if failures.is_empty() else 1)
