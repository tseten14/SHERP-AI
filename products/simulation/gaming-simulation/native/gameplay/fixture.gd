extends Node3D

const Stream = preload("res://world/stream.gd")
const Store = preload("res://world/store.gd")
var chunks = Stream.new()
var car := RigidBody3D.new()
var traffic := Node3D.new()
var pedestrian := Node3D.new()
var camera := Camera3D.new()
var sound := AudioStreamPlayer.new()
var elapsed := 0.0
var steps := 0
var settled := false
var measurements: Array[float] = []
var side_view := false
var last_render_usec := 0
var acceptance := "--acceptance" in OS.get_cmdline_user_args()

func model(parent, dimensions, pos, color):
	var part := MeshInstance3D.new()
	var mesh := BoxMesh.new()
	mesh.size = dimensions
	var paint := StandardMaterial3D.new()
	paint.albedo_color = color
	mesh.material = paint
	part.mesh = mesh
	parent.add_child(part)
	part.position = pos
	return part

func vehicle(parent, color):
	model(parent, Vector3(1.9,.65,4.3), Vector3.ZERO,color)
	model(parent, Vector3(1.65,.55,2.3),Vector3(0,.55,.15),Color("#344958"))
	for x in [-.92,.92]:
		for z in [-1.3,1.3]:
			var wheel := MeshInstance3D.new()
			var tyre := CylinderMesh.new()
			tyre.top_radius = .36
			tyre.bottom_radius = .36
			tyre.height = .23
			var rubber := StandardMaterial3D.new()
			rubber.albedo_color = Color("#262626")
			tyre.material = rubber
			wheel.mesh = tyre
			parent.add_child(wheel)
			wheel.position = Vector3(x,-.22,z)
			wheel.rotation.z = PI/2

func _ready():
	add_child(chunks)
	var sun := DirectionalLight3D.new()
	add_child(sun)
	sun.rotation_degrees = Vector3(-52,-32,0)
	sun.shadow_enabled = true
	var env := WorldEnvironment.new()
	env.environment = Environment.new()
	env.environment.background_mode = Environment.BG_COLOR
	env.environment.background_color = Color("#afcce0")
	env.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.environment.ambient_light_color = Color.WHITE
	env.environment.ambient_light_energy = .65
	add_child(env)
	add_child(car)
	car.freeze = true
	car.position = Vector3(2,1.8,4)
	car.lock_rotation = true
	var shape := CollisionShape3D.new()
	shape.shape = BoxShape3D.new()
	shape.shape.size = Vector3(1.9,1.2,4.3)
	car.add_child(shape)
	vehicle(car,Color("#356ea0"))
	add_child(traffic)
	vehicle(traffic,Color("#bc683e"))
	add_child(pedestrian)
	model(pedestrian,Vector3(.48,1.4,.3),Vector3(0,.8,0),Color("#476956"))
	model(pedestrian,Vector3(.33,.33,.33),Vector3(0,1.65,0),Color("#a87957"))
	add_child(camera)
	add_child(sound)
	sound.stream = AudioStreamWAV.load_from_file(Store.root_path().path_join("fixture-v1/engine.wav"))
	if sound.stream:
		sound.stream.loop_end = int(sound.stream.get_length() * sound.stream.mix_rate)
		sound.stream.loop_mode = AudioStreamWAV.LOOP_FORWARD
		sound.volume_db = -32
		sound.play()
	var help := Label.new()
	help.text = "Gaming Simulation   ·   Phase 1 test track\nArrows to drive   ·   V to change camera   ·   Esc to close"
	help.position = Vector2(16,14)
	add_child(help)

func _unhandled_key_input(event):
	if event is InputEventKey and event.pressed and not event.echo and event.keycode == KEY_V:
		side_view = not side_view

func _process(_delta):
	var now := Time.get_ticks_usec()
	if acceptance and steps > 60 and last_render_usec > 0:
		measurements.append((now-last_render_usec)/1000.0)
	last_render_usec = now
	var offset = Vector3(2.9,2.6,6.5) if side_view or acceptance and steps > 180 else Vector3(0,4.2,8)
	camera.position = car.position + offset
	camera.look_at(car.position + Vector3(0,.7,-5))

func _physics_process(delta):
	elapsed += delta
	if Input.is_key_pressed(KEY_ESCAPE):
		get_tree().quit()
	chunks.update_window(car.position.z, car.linear_velocity.z)
	if chunks.failed or elapsed > 30 and acceptance:
		push_error("Local fixture streaming failed or acceptance timed out")
		get_tree().quit(1)
		return
	if not chunks.resident.has(clampi(Store.grid_cell(car.position.x, car.position.z).y,0,Store.COUNT-1)):
		car.freeze = true
		return
	car.freeze = false
	steps += 1
	if car.position.y < .7 and car.position.y > .45:
		settled = true
	var drive = 1.0 if acceptance and steps > 60 else Input.get_axis("ui_down","ui_up")
	var lateral = Input.get_axis("ui_left","ui_right")
	var velocity = car.linear_velocity
	velocity.z = move_toward(velocity.z,-drive*20,delta*15)
	if car.position.z < -350 and velocity.z < 0 or car.position.z > 10 and velocity.z > 0:
		velocity.z = 0
	velocity.x = lateral*4 if absf(car.position.x + lateral) < 4.5 else 0.0
	car.linear_velocity = velocity
	traffic.position = Vector3(-2,.61,-30+fmod(elapsed*4,40))
	pedestrian.position = Vector3(5.6,absf(sin(elapsed*5))*.05,-10+sin(elapsed*.35)*6)
	pedestrian.rotation.z = sin(elapsed*5)*.04
	if acceptance and car.position.z < -82:
		measurements.sort()
		var chunk = chunks.resident.values()[0]
		var road_texture = chunk.get_child(1).mesh.material.albedo_texture
		var instanced_facade = false
		for child in chunk.get_children():
			if child is MultiMeshInstance3D and child.multimesh.instance_count == 48:
				instanced_facade = child.multimesh.get_instance_transform(0).basis.determinant() > .9
		var valid = instanced_facade and settled and sound.playing and chunks.loaded.size() >= 5 and chunks.peak <= 4 and road_texture != null and absf(traffic.position.z+30)>0.01 and absf(pedestrian.rotation.z)>0.00001 and measurements.size()>0
		if valid:
			var preview = get_viewport().get_texture().get_image()
			valid = preview.save_png(Store.root_path().path_join("fixture-v1/preview.png")) == OK
		if valid:
			print("OFFLINE_PASS ", JSON.stringify({"gpu":RenderingServer.get_video_adapter_name(),"render_driver":RenderingServer.get_current_rendering_driver_name(),"frames":measurements.size(),"median_ms":measurements[measurements.size()/2],"p95_ms":measurements[int(measurements.size()*.95)],"chunks":chunks.loaded.size(),"peak_resident":chunks.peak,"distance_m":4-car.position.z,"audio":sound.playing,"texture_width":road_texture.get_width()}))
		else:
			push_error("Offline subsystem assertion failed: settled=%s y=%s audio=%s loaded=%s peak=%s texture=%s frames=%s" % [settled,car.position.y,sound.playing,chunks.loaded,chunks.peak,road_texture,measurements.size()])
		get_tree().quit(0 if valid else 1)
