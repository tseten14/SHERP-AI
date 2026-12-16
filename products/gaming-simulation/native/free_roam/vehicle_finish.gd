extends RefCounted

# Coachwork sections measured in metres at the local models' original axle origins.
# The driver faces +Z. All additions are visual and live under the replaceable exterior.
var finishes = {}
var surfaces = {}
var light_state = -1


func enamel(color, roughness, metal = 0.0):
	var finish = StandardMaterial3D.new()
	finish.albedo_color = Color(color)
	finish.roughness = roughness
	finish.metallic = metal
	return finish


func lens(color, glow):
	var finish = enamel(color, .17)
	finish.clearcoat_enabled = true
	finish.clearcoat = .85
	finish.clearcoat_roughness = .09
	finish.emission_enabled = true
	finish.emission = Color(glow)
	finish.emission_energy_multiplier = 0.
	return finish


func illuminate(running, brake, reverse, side):
	var state = int(running) + 2 * int(brake) + 4 * int(reverse) + 8 * (side + 1)
	if finishes.is_empty() or state == light_state:
		return
	light_state = state
	finishes.head.emission_energy_multiplier = 4.2 if running else .10
	finishes.tail.emission_energy_multiplier = 4.8 if brake else (1.35 if running else .18)
	finishes.stop.emission_energy_multiplier = 5.2 if brake else 0.
	finishes.reverse.emission_energy_multiplier = 3.5 if reverse else 0.
	finishes.left.emission_energy_multiplier = 4.8 if side == 1 else 0.
	finishes.right.emission_energy_multiplier = 4.8 if side == -1 else 0.


func fit(exterior, kind, beams):
	light_state = -1
	finishes = {
		"satin": enamel("#afb4bc", .25, .88),
		"rubber": enamel("#171a1d", .57),
		"gloss": enamel("#182129", .19, .39),
		"glass": enamel("#14222b", .095, .32),
		"lens": enamel("#550a13", .2, .18),
		"head": lens("#c7d1da", "#fff3df"),
		"tail": lens("#b51c1d", "#ff2410"),
		"stop": lens("#65131a", "#ff1b0a"),
		"reverse": lens("#828994", "#ecf6ff"),
		"left": lens("#5a2e14", "#ff911e"),
		"right": lens("#5a2e14", "#ff911e"),
		"plate": enamel("#dddeda", .44),
	}
	coat_source(exterior)
	var beam
	match kind:
		"sedan-detail":
			beam = Vector3(.645, .735, 2.37)
			sedan()
			headlamps(.713, [.459, .739], [2.392, 2.352])
			number_plate(exterior, Vector3(0, .466, 2.421), "A2  481")
			number_plate(exterior, Vector3(0, .625, -2.45), "A2  481")
		"suv":
			beam = Vector3(.637, .90, 2.30)
			suv()
			headlamps(.893, [.468, .735], [2.301, 2.281])
			number_plate(exterior, Vector3(0, .577, 2.332), "A2  734")
			number_plate(exterior, Vector3(0, .804, -2.326), "A2  734")
		"pickup":
			beam = Vector3(.706, 1.01, 2.63)
			pickup()
			headlamps(.982, [.584, .781], [2.635, 2.62])
			number_plate(exterior, Vector3(0, .543, 2.657), "A2  313")
			number_plate(exterior, Vector3(0, .518, -2.656), "A2  313")
	for i in beams.size():
		beams[i].position = Vector3(-beam.x if i == 0 else beam.x, beam.y, beam.z)
	# One collider-free mesh, batched by finish rather than one node per LED or moulding.
	var detail = MeshInstance3D.new()
	detail.name = "Coachwork"
	detail.mesh = ArrayMesh.new()
	for key in surfaces:
		var surface = surfaces[key]
		surface.set_material(finishes[key])
		surface.commit(detail.mesh)
	surfaces.clear()
	exterior.add_child(detail)


func coat_source(exterior):
	# Packed materials and the wheel atlas are also used by traffic. Never edit shared resources.
	for node in exterior.find_children("*", "MeshInstance3D", true, false):
		for index in node.mesh.get_surface_count():
			var original = node.mesh.surface_get_material(index)
			if not original is StandardMaterial3D:
				continue
			match original.resource_name:
				"paint", "paint_body":
					var paint = original.duplicate()
					paint.clearcoat_enabled = true
					paint.clearcoat = .82
					paint.clearcoat_roughness = .105
					paint.roughness = .235
					paint.metallic = maxf(.38, paint.metallic)
					node.set_surface_override_material(index, paint)
				"light_front":
					node.set_surface_override_material(index, finishes.head)
				"light_rear", "lamp_red":
					node.set_surface_override_material(index, finishes.lens)
				"authored surfaces":
					if str(node.name).begins_with("wheel_"):
						var alloy = original.duplicate()
						# Preserve the source ORM distinctions between tread, disc and spokes.
						alloy.roughness = .91
						alloy.albedo_color = Color("#d7d9dc")
						node.set_surface_override_material(index, alloy)


# Each section lists measured x, height and rearward depth. Mirroring reverses the winding.
func ribbon(key, path, width, side = 1, front = false, taper = 0.):
	if not surfaces.has(key):
		var surface = SurfaceTool.new()
		surface.begin(Mesh.PRIMITIVE_TRIANGLES)
		surfaces[key] = surface
	var tool = surfaces[key]
	var previous
	for p in path:
		var current = Vector3(side * p[0], p[1], -p[2])
		if previous != null:
			var left = (width - Vector3.RIGHT * taper * previous.x) * .5
			var right = (width - Vector3.RIGHT * taper * current.x) * .5
			var a = previous - left
			var b = current - right
			var c = current + right
			var d = previous + left
			var normal = (c - a).cross(b - a).normalized()
			var flip = normal.z < 0. if front else normal.z > 0.
			tool.set_normal(-normal if flip else normal)
			for v in [a, d, c, a, c, b] if flip else [a, b, c, a, c, d]:
				tool.add_vertex(v)
		previous = current


func band(key, path, height, side = 1):
	ribbon(key, path, Vector3.UP * height, side)


func headlamps(y, x, depth):
	# Projectors sit behind a narrow running light, on the slope of each grille.
	for side in [-1, 1]:
		var start = [x[0], y, -depth[0]]
		var end = [x[1], y, -depth[1]]
		ribbon("gloss", [start, end], Vector3.UP * .081, side, true)
		ribbon(
			"head",
			[[x[0], y + .031, -depth[0] - .003], [x[1], y + .031, -depth[1] - .003]],
			Vector3.UP * .011,
			side,
			true
		)
		for t in [.25, .66]:
			var mid = lerpf(x[0], x[1], t)
			var z = -lerpf(depth[0], depth[1], t)
			ribbon(
				"satin",
				[[mid - .033, y - .006, z - .009], [mid + .033, y - .006, z - .004]],
				Vector3.UP * .049,
				side,
				true
			)
			ribbon(
				"head",
				[[mid - .024, y - .006, z - .011], [mid + .024, y - .006, z - .008]],
				Vector3.UP * .033,
				side,
				true
			)


func number_plate(exterior, center, text):
	var y = center.y
	var z = -center.z
	var front = center.z > 0.
	var facing = signf(z)
	ribbon("rubber", [[-.266, y, z], [.266, y, z]], Vector3.UP * .136, 1, front)
	ribbon(
		"plate",
		[[-.252, y, z + facing * .003], [.252, y, z + facing * .003]],
		Vector3.UP * .113,
		1,
		front
	)
	ribbon(
		"gloss",
		[[-.252, y + .049, z + facing * .005], [.252, y + .049, z + facing * .005]],
		Vector3.UP * .012,
		1,
		front
	)
	var letters = Label3D.new()
	letters.name = "FrontRegistration" if front else "Registration"
	letters.font_size = 64
	letters.outline_size = 0
	letters.pixel_size = .00155
	letters.text = text
	letters.modulate = Color("#102b42")
	letters.position = center + Vector3(0, -.005, -.007 * facing)
	letters.rotation.y = 0. if front else PI
	letters.shaded = true
	exterior.add_child(letters)


func sedan():
	# A rolled deck lip, smoked light bridge and twin blade tail clusters.
	band(
		"gloss",
		[
			[-.72, 1.048, 2.371],
			[-.4, 1.05, 2.394],
			[0, 1.056, 2.413],
			[.4, 1.05, 2.394],
			[.72, 1.048, 2.371]
		],
		.027
	)
	ribbon(
		"gloss",
		[
			[-.72, 1.062, 2.371],
			[-.4, 1.064, 2.394],
			[0, 1.07, 2.413],
			[.4, 1.064, 2.394],
			[.72, 1.062, 2.371]
		],
		Vector3(0, -.012, -.084)
	)
	band("satin", [[-.53, .946, 2.392], [0, .949, 2.422], [.53, .946, 2.392]], .016)
	band("gloss", [[-.53, .915, 2.396], [0, .918, 2.427], [.53, .915, 2.396]], .048)
	# Rear screen follows the four contours of the fastback, including the centre bow.
	ribbon(
		"glass",
		[[-.551, 1.249, 1.29], [0, 1.249, 1.347], [.551, 1.249, 1.29]],
		Vector3(0, .25, .71),
		1,
		false,
		.135
	)
	band("stop", [[-.185, 1.157, 1.629], [.185, 1.157, 1.629]], .019)
	for s in [-1, 1]:
		var turn = "left" if s == 1 else "right"
		band(
			"lens",
			[[.50, .922, 2.403], [.604, .949, 2.395], [.807, .95, 2.378], [.87, .948, 2.366]],
			.144,
			s
		)
		band(
			"tail",
			[[.51, .949, 2.408], [.617, .995, 2.399], [.812, .997, 2.382], [.864, .992, 2.371]],
			.026,
			s
		)
		band("tail", [[.527, .915, 2.408], [.631, .939, 2.403], [.828, .941, 2.38]], .018, s)
		band("reverse", [[.54, .889, 2.405], [.648, .891, 2.404]], .019, s)
		band(turn, [[.688, .895, 2.401], [.808, .895, 2.389], [.86, .898, 2.376]], .022, s)
		ribbon(
			turn,
			[[.747, .721, -2.343], [.803, .722, -2.318], [.85, .723, -2.258]],
			Vector3.UP * .018,
			s,
			true
		)
		band("satin", [[0, .523, 2.49], [.68, .523, 2.49]], .012, s)
		band("gloss", [[.445, .397, 2.411], [.67, .398, 2.396], [.75, .42, 2.389]], .073, s)
		band("satin", [[.475, .398, 2.416], [.656, .4, 2.4]], .045, s)
		band("rubber", [[.486, .399, 2.42], [.645, .4, 2.405]], .027, s)
		band("satin", [[0, .785, 2.434], [.048, .819, 2.433], [.115, .819, 2.431]], .013, s)
		band("satin", [[0, .813, 2.434], [.024, .833, 2.433]], .011, s)


func suv():
	ribbon(
		"glass",
		[[-.63, 1.394, 2.158], [0, 1.394, 2.169], [.63, 1.394, 2.158]],
		Vector3(0, .269, .124)
	)
	band("stop", [[-.174, 1.599, 2.117], [.174, 1.599, 2.117]], .018)
	band("satin", [[-.5, 1.095, 2.26], [0, 1.098, 2.279], [.5, 1.095, 2.26]], .021)
	band("rubber", [[-.475, 1.25, 2.231], [-.17, 1.257, 2.23], [.205, 1.265, 2.228]], .018)
	for s in [-1, 1]:
		var turn = "left" if s == 1 else "right"
		band(
			"tail",
			[[.49, 1.115, 2.263], [.589, 1.149, 2.251], [.838, 1.142, 2.244], [.875, 1.125, 2.24]],
			.023,
			s
		)
		band("tail", [[.516, 1.08, 2.27], [.76, 1.078, 2.259], [.85, 1.025, 2.263]], .023, s)
		band(turn, [[.622, 1.111, 2.256], [.855, 1.108, 2.246]], .018, s)
		band("reverse", [[.53, 1.047, 2.271], [.661, 1.048, 2.269]], .022, s)
		ribbon(
			turn,
			[[.735, .894, -2.281], [.78, .892, -2.279], [.84, .89, -2.204]],
			Vector3.UP * .016,
			s,
			true
		)
		band("lens", [[.62, .603, 2.31], [.804, .616, 2.303]], .033, s)
		band("satin", [[0, .467, 2.329], [.519, .466, 2.31], [.785, .504, 2.302]], .04, s)


func pickup():
	ribbon(
		"glass", [[-.623, 1.49, .948], [0, 1.49, .959], [.623, 1.49, .948]], Vector3(0, .337, .023)
	)
	band("stop", [[-.17, 1.724, .939], [.17, 1.724, .939]], .034)
	band("rubber", [[-.785, 1.245, 2.569], [.785, 1.245, 2.569]], .048)
	band("gloss", [[-.177, 1.137, 2.57], [.177, 1.137, 2.57]], .092)
	band("satin", [[-.111, 1.14, 2.576], [.111, 1.14, 2.576]], .02)
	band("satin", [[-.785, .73, 2.565], [.785, .73, 2.565]], .017)
	for s in [-1, 1]:
		var turn = "left" if s == 1 else "right"
		ribbon("tail", [[.826, .878, 2.595], [.826, 1.209, 2.595]], Vector3.RIGHT * .021, s)
		ribbon("tail", [[.892, .878, 2.595], [.892, 1.209, 2.595]], Vector3.RIGHT * .014, s)
		for y in [.88, 1.067, 1.208]:
			band("tail", [[.827, y, 2.598], [.89, y, 2.598]], .019, s)
		band(turn, [[.841, 1.148, 2.6], [.881, 1.148, 2.6]], .075, s)
		band("reverse", [[.839, 1.01, 2.6], [.881, 1.01, 2.6]], .054, s)
		ribbon(turn, [[.791, .998, -2.62], [.877, .998, -2.599]], Vector3.UP * .02, s, true)
		for x in [.71, .755]:
			ribbon("rubber", [[x, .691, 2.562], [x, 1.215, 2.562]], Vector3.RIGHT * .009, s)
		band("gloss", [[.36, .508, 2.656], [.797, .508, 2.656]], .074, s)
		band("lens", [[.542, .511, 2.662], [.769, .511, 2.662]], .026, s)
