extends SceneTree

const Vehicle = preload("res://free_roam/vehicle.gd")
const Store = preload("res://world/store.gd")
var failures = []
var samples = {}
var checks = 0


func _initialize():
	call_deferred("run")


func check(test, message):
	checks += 1
	if not test:
		failures.append(message)


func check_visibility(car):
	# Test the actual packed body, including overhangs. A lamp can fit the AABB and
	# still disappear behind the rear hatch, particularly on the taller vehicles.
	var body = car.visual.find_child("body", true, false)
	var detail = car.visual.get_node("Coachwork")
	var src = body.mesh.generate_triangle_mesh()
	var trim = detail.mesh.generate_triangle_mesh()
	var emitters = {}
	var count = 0
	for s in detail.mesh.get_surface_count():
		var key = car.finish.finishes.find_key(detail.mesh.surface_get_material(s))
		var vertices = detail.mesh.surface_get_arrays(s)[Mesh.ARRAY_VERTEX]
		for i in range(0, vertices.size(), 3):
			var point = (vertices[i] + vertices[i + 1] + vertices[i + 2]) / 3.
			var normal = (vertices[i + 2] - vertices[i]).cross(vertices[i + 1] - vertices[i])
			var from = Vector3(0, 3.4, sign(point.z) * 6.7)
			var label = "%s %s at %s" % [car.model_name, key, point]
			check(normal.dot(from - point) > 0., "back-facing " + label)
			var start = body.to_local(detail.to_global(from))
			var end = body.to_local(detail.to_global(point))
			check(src.intersect_segment(start, end).is_empty(), "body blocks " + label)
			if key in ["left", "right", "tail", "stop", "reverse", "head"]:
				emitters[key] = true
				var before_lens = point.move_toward(from, .001)
				check(trim.intersect_segment(from, before_lens).is_empty(), "trim blocks " + label)
				if key in ["left", "right"]:
					check((point.x > 0) == (key == "left"), "wrong turn side " + label)
			count += 1
	check(emitters.size() == 6, "missing lights")
	check(count < 200, "detail triangle budget")
	samples[car.model_name] = count


func check_lights(car):
	var mat = car.finish.finishes
	car.lamps_on = false
	car.braking = false
	car.gear = 1
	car.update_lights()
	var day = mat.tail.emission_energy_multiplier
	check(not car.lights[0].visible, "daytime beam")
	car.lamps_on = true
	car.update_lights()
	var night = mat.tail.emission_energy_multiplier
	check(car.lights[0].visible and night > day, "night lighting")
	check(mat.stop.emission_energy_multiplier == 0, "stop lamp while cruising")
	car.braking = true
	car.update_lights()
	check(
		mat.stop.emission_energy_multiplier > 0 and mat.tail.emission_energy_multiplier > night,
		"night braking"
	)
	car.gear = -1
	car.update_lights()
	check(mat.reverse.emission_energy_multiplier > 0, "reverse light")
	car.finish.illuminate(true, true, false, 1)
	check(
		mat.left.emission_energy_multiplier > 0 and mat.right.emission_energy_multiplier == 0,
		"left turn"
	)
	car.finish.illuminate(false, true, false, -1)
	check(
		mat.left.emission_energy_multiplier == 0 and mat.right.emission_energy_multiplier > 0,
		"right turn"
	)
	check(
		mat.tail.emission_energy_multiplier > night and mat.stop.emission_energy_multiplier > 0,
		"braking during turn"
	)


func check_cabin(car, cabin):
	car.lamps_on = true
	car.update_lights()
	car.visual.hide()
	check(car.lights[0].is_visible_in_tree(), "cockpit hides the forward beam")
	car.steering = .1
	car.speed = 26.8224
	car.gear = 4
	car.rpm = 3000
	cabin.step(car)
	check(is_zero_approx(cabin.needles[0].rotation.z), "60 mph speed needle")
	check(is_zero_approx(cabin.needles[1].rotation.z), "3000 rpm needle")
	check(is_equal_approx(cabin.wheel.rotation.z, .42), "steering wheel")
	check(cabin.readout.text == "D4    060  MPH", "speed and gear display")
	check(cabin.last_model == car.model_name, "model change")
	car.gear = -1
	car.speed = -1.34
	cabin.step(car)
	check(cabin.readout.text == "R    003  MPH", "reverse display")
	check(cabin.readout.layers & cabin.rear_camera.cull_mask == 0, "mirror shows cabin instruments")
	car.visual.show()


func run():
	var dir = Store.root_path().path_join("ann-arbor")
	var data = JSON.parse_string(FileAccess.get_file_as_string(dir.path_join("free-roam.json")))
	var car = Vehicle.new()
	root.add_child(car)
	car.freeze = true
	var cabin = preload("res://free_roam/interior.gd").new()
	car.add_child(cabin)
	for kind in ["sedan-detail", "suv", "pickup", "sedan-detail"]:
		var old = car.visual
		car.setup(dir.path_join(data.directory), kind)
		check(not is_instance_valid(old), "old exterior retained")
		check(car.wheels.size() == 4 and car.lights.size() == 2, "duplicate wheels or beams")
		check(
			car.find_children("*", "CollisionShape3D", true, false).size() == 1,
			"coachwork must not add collision"
		)
		var body = car.visual.find_child("body", true, false)
		var paints = 0
		for i in body.mesh.get_surface_count():
			var base = body.mesh.surface_get_material(i)
			if base.resource_name.begins_with("paint"):
				var finish = body.get_active_material(i)
				check(
					finish != base and finish.clearcoat_enabled,
					"paint must be local to this vehicle"
				)
				paints += 1
		check(paints > 0, "no body paint")
		check_lights(car)
		check_visibility(car)
		check_cabin(car, cabin)
	car.free()
	print("VEHICLE_VISUALS ", checks, " checks, triangles=", samples, " failures=", failures)
	quit(0 if failures.is_empty() else 1)
