extends Node3D

var tracks = {}
var car
var gear = 1
var traffic_voices = []
var traffic_timer = 0.


func setup(directory, vehicle):
	car = vehicle
	for bus in ["Vehicle", "Environment", "Effects"]:
		if AudioServer.get_bus_index(bus) >= 0:
			continue
		AudioServer.add_bus()
		AudioServer.set_bus_name(AudioServer.bus_count - 1, bus)
	for key in ["motor", "wind", "tire", "rain", "horn", "impact", "shift"]:
		var source = AudioStreamPlayer3D.new()
		var stream = AudioStreamWAV.load_from_file(directory.path_join(key + ".wav"))
		if not stream:
			stop_all()
			return
		if key not in ["impact", "shift"]:
			stream.loop_mode = AudioStreamWAV.LOOP_FORWARD
			stream.loop_end = stream.data.size() / 2
		source.stream = stream
		source.max_distance = 85.
		source.unit_size = 6.
		source.bus = (
			"Environment"
			if key in ["wind", "rain"]
			else ("Vehicle" if key in ["motor", "shift"] else "Effects")
		)
		source.volume_db = -70
		add_child(source)
		tracks[key] = source
		if key not in ["horn", "impact", "shift"]:
			source.play()
	for i in 4:
		var voice = AudioStreamPlayer3D.new()
		voice.stream = tracks.motor.stream
		voice.bus = "Environment"
		voice.max_distance = 52.
		voice.unit_size = 3.5
		voice.volume_db = -65.
		add_child(voice)
		traffic_voices.append(voice)
	car.body_entered.connect(
		func(_body):
			if car.linear_velocity.length() > 2. and tracks.has("impact"):
				tracks.impact.volume_db = -9.
				tracks.impact.play()
	)


func step(wet, horn):
	if tracks.size() != 7:
		return
	tracks.motor.pitch_scale = clampf(car.rpm / 1750., .49, 3.)
	tracks.motor.volume_db = -14. + car.throttle * 4
	tracks.wind.volume_db = linear_to_db(clampf(absf(car.speed) / 75., .001, .45))
	tracks.tire.volume_db = linear_to_db(clampf((car.slip - .8) * .12, .001, .65))
	tracks.rain.volume_db = -12. if wet else -65.
	if horn and not tracks.horn.playing:
		tracks.horn.volume_db = -8.
		tracks.horn.play()
	elif not horn:
		tracks.horn.stop()
	if gear != car.gear:
		tracks.shift.volume_db = -8
		tracks.shift.play()
		gear = car.gear


func traffic(streets, dt):
	traffic_timer -= dt
	if traffic_timer > 0:
		return
	traffic_timer = .12
	var nearest = []
	for actor in streets.fleets:
		if actor.active and actor.node.position.distance_squared_to(car.position) < 2704.:
			nearest.append(actor)
	nearest.sort_custom(
		func(a, b):
			return (
				a.node.position.distance_squared_to(car.position)
				< b.node.position.distance_squared_to(car.position)
			)
	)
	for i in traffic_voices.size():
		var voice = traffic_voices[i]
		if i >= nearest.size():
			voice.stop()
			continue
		var actor = nearest[i]
		voice.global_position = actor.node.position
		voice.volume_db = -14.
		voice.pitch_scale = .60 + actor.speed * .043 + i * .018
		if not voice.playing:
			voice.play()


func stop_all():
	for voice in traffic_voices:
		voice.stop()
		voice.stream = null
	traffic_voices.clear()
	for source in tracks.values():
		source.stop()
		source.stream = null
	tracks.clear()
