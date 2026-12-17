extends SceneTree

const Vehicle = preload("res://free_roam/vehicle.gd")
const Store = preload("res://world/store.gd")
var car
var frame = 0
var measurements = {}
var failures = []
var brake_position
var baseline_angle


func check(condition, message):
	if not condition:
		failures.append(message)


func slab(owner, where, size):
	var body = StaticBody3D.new()
	var box = BoxShape3D.new()
	box.size = size
	var collider = CollisionShape3D.new()
	collider.shape = box
	body.add_child(collider)
	body.position = where
	owner.add_child(body)
	return body


func _initialize():
	call_deferred("start")


func start():
	var dir = Store.root_path().path_join("ann-arbor")
	var data = JSON.parse_string(FileAccess.get_file_as_string(dir.path_join("free-roam.json")))
	slab(root, Vector3(0, -.5, 0), Vector3(400, 1, 800))
	car = Vehicle.new()
	root.add_child(car)
	car.setup(dir.path_join(data.directory), "sedan-detail")
	car.position.y = 2.5
	physics_frame.connect(tick)


func tick():
	frame += 1
	match frame:
		120:
			check(car.contacts == 4, "suspension failed to settle")
			check(absf(car.position.y) < .15, "ride height")
			measurements.rest_height_m = car.position.y
			car.throttle = 1.
		540:
			measurements.speed_mps = car.speed
			check(car.speed > 12 and car.gear >= 2, "acceleration and automatic upshift")
			car.throttle = 0.
			car.pedal = 1.
			brake_position = car.position
		750:
			measurements.braking_plus_reverse_m = car.position.distance_to(brake_position)
			check(car.speed < -.5 and car.gear == -1, "reverse transition")
			car.pedal = 0.
			car.throttle = 1.
		1000:
			baseline_angle = car.rotation.y
			car.steer_input = .6
		1090:
			check(absf(angle_difference(car.rotation.y, baseline_angle)) > .2, "steering")
			car.steer_input = 0.
			car.handbrake = true
			car.throttle = 0.
		1220:
			check(car.contacts >= 3 and car.global_basis.y.y > .75, "handbrake stability")
			car.freeze = true
			car.handbrake = false
			car.position = Vector3(0, .15, -24)
			car.rotation = Vector3.ZERO
			car.linear_velocity = Vector3.ZERO
			car.angular_velocity = Vector3.ZERO
			slab(root, Vector3(0, 1, 0), Vector3(12, 2, .3))
		1224:
			car.freeze = false
			car.throttle = 1.
		1580:
			measurements.wall_z = car.position.z
			check(car.position.z < 0 and car.position.z > -4, "collision or tunneling")
			print("ROAM_PHYSICS ", JSON.stringify(measurements), " failures=", failures)
			quit(0 if failures.is_empty() else 1)
