extends Node3D
var wheel = Node3D.new()
var needles = []
var rear_view = SubViewport.new()
var rear_camera = Camera3D.new()
var mirror_age = -100
var mirror_side = false
var dash
var trim
var lining
var glass
var dial
var ink
var accent
var readout
var hood_paint
var last_model = ""
var pane = ShaderMaterial.new()
var windscreen = Node3D.new()
var pivots = []
var phase = 0.
var side_camera = Camera3D.new()
var side_view = SubViewport.new()


func material(color, metallic = 0.):
	var m = StandardMaterial3D.new()
	m.albedo_color = Color(color)
	m.roughness = .65
	m.metallic = metallic
	return m


func part(parent, mesh, m, where):
	var part_node = MeshInstance3D.new()
	part_node.mesh = mesh
	part_node.layers = 4
	part_node.material_override = m
	part_node.position = where
	parent.add_child(part_node)
	return part_node


func block(parent, size, m, where):
	var box = BoxMesh.new()
	box.size = size
	return part(parent, box, m, where)


func disc(parent, r, depth, finish, where):
	var face = CylinderMesh.new()
	face.top_radius = r
	face.bottom_radius = r
	face.height = depth
	face.rings = 1
	face.radial_segments = 48
	var node = part(parent, face, finish, where)
	node.rotation.x = PI / 2.


func ring(parent, radius, tube, finish, where):
	var torus = TorusMesh.new()
	torus.inner_radius = radius - tube
	torus.outer_radius = radius + tube
	torus.rings = 64
	torus.ring_segments = 12
	var node = part(parent, torus, finish, where)
	node.rotation.x = PI / 2.


func lettering(parent, text, where, size):
	var label = Label3D.new()
	label.layers = 4
	label.font_size = 48
	label.outline_size = 0
	label.pixel_size = size / 48.
	label.modulate = Color("#c8dadd")
	label.text = text
	label.position = where
	label.rotation.y = PI
	parent.add_child(label)
	return label


func fascia(finish, profile):
	# Sweep the hand-shaped dashboard section around the passenger compartment.
	var tool = SurfaceTool.new()
	tool.begin(Mesh.PRIMITIVE_TRIANGLES)
	var last = []
	for i in range(-8, 9):
		var x = i * .104
		var current = []
		for p in profile:
			current.append(Vector3(x, p.y, p.x - .10 * x * x))
		if last.size() > 0:
			for j in range(profile.size() - 1):
				for v in [
					last[j], current[j], current[j + 1], last[j], current[j + 1], last[j + 1]
				]:
					tool.add_vertex(v)
		last = current
	tool.generate_normals()
	part(self, tool.commit(), finish, Vector3.ZERO)


func instruments():
	# A canted instrument binnacle keeps the needles clear of the upholstered brow.
	for x in [-.067, .067]:
		var dial_root = Node3D.new()
		add_child(dial_root)
		dial_root.position = Vector3(.33 + x, .945, .542)
		dial_root.rotation.x = .36
		disc(dial_root, .066, .032, ink, Vector3.ZERO)
		ring(dial_root, .062, .0026, trim, Vector3(0, 0, -.016))
		for i in 13:
			var angle = -2.1 + i * .35
			var tick = block(
				dial_root,
				Vector3(.002, .009 if i % 2 == 0 else .005, .001),
				accent if x > 0 and i >= 11 else dial,
				Vector3(-.054 * sin(angle), .054 * cos(angle), -.017)
			)
			tick.rotation.z = angle
			if i % 2 == 0:
				var number = i * 10 if x < 0 else i / 2
				lettering(
					dial_root,
					str(number),
					Vector3(-.041 * sin(angle), .041 * cos(angle), -.018),
					.010
				)
		lettering(dial_root, "MPH" if x < 0 else "RPM x 1000", Vector3(0, -.025, -.018), .0075)
		var arm = Node3D.new()
		dial_root.add_child(arm)
		arm.position.z = -.020
		block(arm, Vector3(.0028, .055, .002), accent, Vector3(0, .020, 0))
		disc(dial_root, .006, .004, trim, Vector3(0, 0, -.023))
		needles.append(arm)


func steering_wheel():
	add_child(wheel)
	wheel.position = Vector3(.33, .904, .435)
	var leather = material("#1c2025")
	leather.roughness = .48
	ring(wheel, .158, .016, leather, Vector3.ZERO)
	ring(wheel, .147, .0017, lining, Vector3(0, 0, -.012))
	for side in [-1, 1]:
		var spoke = block(wheel, Vector3(.113, .032, .024), dash, Vector3(.095 * side, .001, 0))
		spoke.rotation.z = side * .12
		block(spoke, Vector3(.108, .004, .003), trim, Vector3(0, -.014, -.012))
		block(spoke, Vector3(.061, .021, .004), ink, Vector3(0, 0, -.013))
		for k in [-1, 0, 1]:
			block(spoke, Vector3(.010, .002, .001), dial, Vector3(k * .017, 0, -.016))
		var lower = block(wheel, Vector3(.014, .125, .014), trim, Vector3(.024 * side, -.092, 0))
		lower.rotation.z = side * .24
	disc(wheel, .061, .032, leather, Vector3.ZERO)
	ring(wheel, .058, .002, trim, Vector3(0, 0, -.016))
	disc(wheel, .018, .004, ink, Vector3(0, 0, -.018))
	for side in [-1, 1]:
		var mark = block(wheel, Vector3(.016, .003, .002), trim, Vector3(side * .006, 0, -.021))
		mark.rotation.z = side * .58


func install_wipers():
	add_child(windscreen)
	windscreen.position = Vector3(0., .938, .913)
	windscreen.rotation.x = -.55
	pane.shader = preload("res://free_roam/windshield.gdshader")
	var quad = QuadMesh.new()
	quad.size = Vector2(1.48, .72)
	var screen = part(windscreen, quad, pane, Vector3(0., .36, 0.))
	screen.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	for x in [.56, -.11]:
		var pivot = Node3D.new()
		windscreen.add_child(pivot)
		pivots.append(pivot)
		pivot.position = Vector3(x, 0., .009)
		block(pivot, Vector3(.41, .009, .014), ink, Vector3(-.205, 0., .012))
		block(pivot, Vector3(.586, .016, .009), ink, Vector3(-.398, 0., 0.))
		block(pivot, Vector3(.36, .003, .002), lining, Vector3(-.401, .006, -.005))
	disc(windscreen, .018, .024, ink, Vector3(.56, 0., .013))
	windscreen.hide()


func wing_mirror():
	# Driver side has a wider, outward-facing view, independent of the rear mirror.
	side_view.size = Vector2i(224, 128)
	side_view.render_target_update_mode = SubViewport.UPDATE_DISABLED
	add_child(side_view)
	side_view.world_3d = get_world_3d()
	side_view.add_child(side_camera)
	side_camera.current = true
	side_camera.cull_mask = 1
	side_camera.fov = 46.
	side_camera.far = 105.
	var shell = block(self, Vector3(.222,.123,.056), ink, Vector3(.909,1.066,.54))
	shell.rotation.y = .51
	block(self,Vector3(.117,.026,.041),ink,Vector3(.819,1.007,.545))
	var mirror = QuadMesh.new()
	mirror.size = Vector2(.201,.101)
	var silver = glass.duplicate()
	silver.albedo_texture = side_view.get_texture()
	silver.uv1_scale.x = -1.
	var face = part(shell, mirror, silver, Vector3(0.,0.,-.029))
	face.rotation.y = PI


func _ready():
	dash = ShaderMaterial.new()
	dash.shader = preload("res://free_roam/cabin_trim.gdshader")
	dash.set_shader_parameter("leather",Color("#23272a"))
	trim = material("#a7acae", .72)
	trim.roughness = .29
	lining = material("#393a3b")
	glass = material("#2c424c", .38)
	dial = material("#c8dadd")
	ink = material("#090d11")
	accent = material("#de4a27")
	for m in [dial, accent]:
		m.emission_enabled = true
		m.emission = m.albedo_color
		m.emission_energy_multiplier = .82
	# A closed footwell, cowl and door tops keep the roadway below the windshield.
	fascia(
		lining, [Vector2(.45, .30), Vector2(.442, .674), Vector2(.466, .718), Vector2(.486, .744)]
	)
	fascia(ink, [Vector2(.486, .744), Vector2(.498, .776), Vector2(.5, .806)])
	fascia(trim, [Vector2(.5, .806), Vector2(.504, .815)])
	fascia(
		dash,
		[
			Vector2(.504, .815),
			Vector2(.505, .86),
			Vector2(.516, .888),
			Vector2(.538, .904),
			Vector2(.582, .917),
			Vector2(.653, .924),
			Vector2(.785, .928),
			Vector2(1.09, .887)
		]
	)
	block(self, Vector3(1.66, .08, 1.48), lining, Vector3(0, .27, .12))
	block(self, Vector3(.22, .31, .76), lining, Vector3(0, .48, .14))
	hood_paint = material("#1d2e48", .63)
	hood_paint.clearcoat_enabled = true
	hood_paint.roughness = .24
	hood_paint.clearcoat = .92
	hood_paint.clearcoat_roughness = .082
	fascia(hood_paint, [Vector2(.96,.86),Vector2(1.22,.85),Vector2(1.8,.81),Vector2(2.14,.74)])
	for side in [-1,1]:
		var crease = block(self,Vector3(.018,.012,1.04),hood_paint,Vector3(side*.59,.83,1.51))
		crease.rotation = Vector3(.08,side*.058,0.)
	block(self, Vector3(1.58, .083, .57), lining, Vector3(0, 1.548, .30))
	for side in [-1, 1]:
		var door = block(self, Vector3(.095, .53, 1.32), lining, Vector3(side * .79, .66, .09))
		block(door, Vector3(.05, .031, .61), trim, Vector3(-side * .05, .115, -.04))
		block(door, Vector3(.14, .07, .48), dash, Vector3(-side * .055, -.03, .06))
		block(door, Vector3(.111, .021, .17), trim, Vector3(-side * .041, .144, .23))
	for x in [-.56, .58]:
		block(self, Vector3(.152, .057, .018), ink, Vector3(x, .857, .459))
		for k in range(-2, 3):
			block(self, Vector3(.143, .003, .012), lining, Vector3(x, .856 + k * .01, .445))
		block(self, Vector3(.024, .006, .013), trim, Vector3(x, .856, .442))
	var console = block(self, Vector3(.244, .11, .026), ink, Vector3(.004, .87, .478))
	console.rotation.x = .34
	readout = lettering(console, "", Vector3(0, .014, -.015), .032)
	lettering(console, "ANN ARBOR    /    MI", Vector3(0, -.024, -.015), .012)
	for side in [-1, 1]:
		var pillar = block(self, Vector3(.066, .77, .085), lining, Vector3(.71 * side, 1.18, .65))
		pillar.rotation.x = -.46
		pillar.rotation.z = side * .22
		block(pillar, Vector3(.005, .74, .091), dash, Vector3(side * .034, 0, 0))
	block(self, Vector3(.218, .082, .027), lining, Vector3(-.01, 1.42, .64))
	rear_view.size = Vector2i(448, 144)
	rear_view.render_target_update_mode = SubViewport.UPDATE_DISABLED
	rear_view.transparent_bg = false
	add_child(rear_view)
	rear_view.world_3d = get_world_3d()
	rear_view.add_child(rear_camera)
	rear_camera.current = true
	rear_camera.cull_mask = 1
	rear_camera.fov = 59
	rear_camera.far = 140.
	var mirror = QuadMesh.new()
	mirror.size = Vector2(.20, .067)
	glass.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	glass.albedo_color = Color.WHITE
	glass.albedo_texture = rear_view.get_texture()
	glass.uv1_scale.x = -1.
	var surface = part(self, mirror, glass, Vector3(-.01, 1.42, .622))
	surface.rotation.y = PI
	block(self, Vector3(.015, .07, .024), lining, Vector3(-.01, 1.47, .648))
	instruments()
	steering_wheel()
	wing_mirror()
	install_wipers()
	for side in [-1,1]:
		var paddle = block(self,Vector3(.021,.075,.018),lining,Vector3(.33+side*.141,.943,.474))
		paddle.rotation.z = side*.21
		lettering(paddle,"+" if side == -1 else "−",Vector3(0,.028,-.011),.018)
	for k in range(-3,4):
		block(self,Vector3(.023,.004,.118),ink,Vector3(.33+k*.027,.926,.794))
	# Recessed cluster brow with a satin strip following the edge.
	for i in range(-8,9):
		var x = i*.019
		var h = 1.03-1.76*x*x
		var lip = block(self,Vector3(.022,.013,.089),dash,Vector3(.33+x,h,.592))
		lip.rotation.z = atan(-3.52*x)
		block(lip,Vector3(.022,.002,.004),trim,Vector3(0,-.004,-.045))


func mirror_lighting(source):
	# Both cameras share the game's sky and the current weather. Avoid a
	# second pair of screen-space passes and recursive reflections.
	var mirror_env = source.duplicate()
	mirror_env.ssr_enabled = false
	mirror_env.ssil_enabled = false
	mirror_env.ssao_enabled = false
	mirror_env.glow_enabled = false
	rear_camera.environment = mirror_env
	side_camera.environment = mirror_env
	for view in [side_view, rear_view]:
		view.mesh_lod_threshold = 3.
		view.positional_shadow_atlas_size = 0
	mirror_age = -100
	mirror_side = false


func step(car, dt = 0., weather = 0):
	windscreen.visible = weather in [4,5,8,10]
	if windscreen.visible:
		phase = fposmod(phase + dt*(.47 if weather == 5 else .88),1.)
		pane.set_shader_parameter("phase",phase)
		pane.set_shader_parameter("rain",.61 if weather == 5 else 1.)
		for pivot in pivots:
			pivot.rotation.z = -(.04+.84*(1.-cos(TAU*phase)))
	else:
		phase = 0.
	if last_model != car.model_name:
		last_model = car.model_name
		hood_paint.albedo_color = Color(
			{"sedan-detail": "#35455f", "suv": "#7c242b", "pickup": "#e7e7e6"}[last_model]
		)
	var gear = "R" if car.gear < 0 else "D" + str(car.gear)
	var speed_label = "%s    %03d  MPH" % [gear, roundi(absf(car.speed) * 2.236936)]
	if speed_label != readout.text:
		readout.text = speed_label
	var tick = Time.get_ticks_msec()
	# Spread the two ~15 Hz auxiliary views across separate frames. Rebuild
	# both on entry, even if the previous cockpit session ended mid-cycle.
	var first = tick - mirror_age > 240
	if first or tick - mirror_age >= 32:
		mirror_age = tick
		if first or mirror_side:
			side_camera.global_transform = car.global_transform * Transform3D(
				Basis(Vector3.UP,-.32),Vector3(.98,1.05,.47)
			)
			side_view.render_target_update_mode = SubViewport.UPDATE_ONCE
		if first or not mirror_side:
			rear_camera.global_transform = car.global_transform.translated_local(
				Vector3(0, 1.27, -2.16)
			)
			rear_view.render_target_update_mode = SubViewport.UPDATE_ONCE
		mirror_side = not mirror_side
	wheel.rotation.z = car.steering * 4.2
	needles[0].rotation.z = -2.1 + clampf(absf(car.speed) / 53.6448, 0, 1) * 4.2
	needles[1].rotation.z = -2.1 + clampf(car.rpm / 6000., 0, 1) * 4.2
