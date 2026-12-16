extends Node3D
var wheel = Node3D.new()
var needles = []
var rear_view = SubViewport.new()
var rear_camera = Camera3D.new()
var mirror_age = 0.
var dash
var trim
var lining
var glass
var dial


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


func _ready():
	dash = material("#262b2e")
	trim = material("#767f81", .55)
	lining = material("#393a3b")
	glass = material("#2c424c", .38)
	dial = material("#ded7bc")
	# A closed footwell, cowl and door tops keep the roadway below the windshield.
	block(self, Vector3(1.69, .56, .48), dash, Vector3(0, .61, .70))
	block(self, Vector3(1.66, .08, 1.48), lining, Vector3(0, .27, .12))
	block(self, Vector3(.22, .31, .76), lining, Vector3(0, .48, .14))
	var bonnet = block(
		self, Vector3(1.52, .045, 1.0), material("#1d2e48", .63), Vector3(0, .83, 1.52)
	)
	bonnet.rotation.x = .07
	block(self, Vector3(1.47, .06, .23), lining, Vector3(0, 1.50, .44))
	for side in [-1, 1]:
		var door = block(self, Vector3(.095, .53, 1.32), lining, Vector3(side * .79, .66, .09))
		block(door, Vector3(.05, .031, .61), trim, Vector3(-side * .05, .115, -.04))
		block(door, Vector3(.14, .07, .48), dash, Vector3(-side * .055, -.03, .06))
	var top = block(self, Vector3(1.66, .16, .46), dash, Vector3(0, .87, .80))
	top.rotation.x = -.12
	block(self, Vector3(1.55, .023, .025), trim, Vector3(0, .84, .57))
	for side in [-1, 1]:
		var pillar = block(self, Vector3(.066, .77, .085), lining, Vector3(.71 * side, 1.18, .65))
		pillar.rotation.x = -.46
		pillar.rotation.z = side * .22
		block(self, Vector3(.27, .038, .025), dash, Vector3(.59 * side, .91, .563))
	block(self, Vector3(.218, .082, .027), lining, Vector3(-.01, 1.42, .64))
	rear_view.size = Vector2i(320, 96)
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
	var surface = part(self, mirror, glass, Vector3(-.01, 1.42, .622))
	surface.rotation.y = PI
	block(self, Vector3(.015, .07, .024), lining, Vector3(-.01, 1.47, .648))
	for x in [-.067, .067]:
		var gauge = CylinderMesh.new()
		gauge.top_radius = .064
		gauge.bottom_radius = .064
		gauge.height = .013
		var disc = part(self, gauge, lining, Vector3(.33 + x, .936, .65))
		disc.rotation.x = PI / 2.
		for i in 9:
			var angle = -2.1 + i * .51
			var tick = block(
				self,
				Vector3(.004, .009, .003),
				dial,
				Vector3(.33 + x + .052 * sin(angle), .936 + .052 * cos(angle), .64)
			)
			tick.rotation.z = -angle
		var arm = Node3D.new()
		arm.position = Vector3(.33 + x, .936, .637)
		add_child(arm)
		block(arm, Vector3(.003, .047, .002), material("#d66940"), Vector3(0, .023, 0))
		needles.append(arm)
	add_child(wheel)
	wheel.position = Vector3(.33, .914, .435)
	var torus = TorusMesh.new()
	torus.inner_radius = .147
	torus.outer_radius = .173
	var rim = part(wheel, torus, dash, Vector3.ZERO)
	rim.rotation.x = PI / 2.
	block(wheel, Vector3(.272, .026, .028), lining, Vector3.ZERO)
	block(wheel, Vector3(.037, .14, .024), lining, Vector3(0, -.072, 0))
	var hub = block(wheel, Vector3(.092, .072, .045), dash, Vector3.ZERO)
	block(hub, Vector3(.033, .007, .002), trim, Vector3(0, 0, -.023))


func step(car):
	var tick = Time.get_ticks_msec()
	if tick - mirror_age > 65:
		mirror_age = tick
		rear_camera.global_transform = car.global_transform.translated_local(
			Vector3(0, 1.27, -2.16)
		)
		rear_view.render_target_update_mode = SubViewport.UPDATE_ONCE
	wheel.rotation.z = car.steering * 4.2
	needles[0].rotation.z = 2.1 - clampf(absf(car.speed) / 55., 0, 1) * 4.2
	needles[1].rotation.z = 2.1 - clampf(car.rpm / 6500., 0, 1) * 4.2
