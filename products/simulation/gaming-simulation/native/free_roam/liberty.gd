extends RefCounted

# This resource is present only in the pilot pack. Older packs stay playable.
const PATH = "res://sherpai_ann_arbor/liberty.scn"
const STATIC_LAYER = 8
const APPROACH = 2153
var fronts
var field
var probes = {}
var snapshots = {}
var raster_only = "--liberty-raster" in OS.get_cmdline_user_args()


func _init():
	fronts = load(PATH)
	var model = fronts.instantiate()
	field = model.get_meta("horizon")
	model.free()


func align_stops(roads):
	# Northbound stop lines in the pilot. The paint begins at northing
	# 181 m and 282 m, before the junction-width estimate. Carry the
	# setback through predecessor segments so agents brake in advance.
	for index in roads.nearby(Vector3(-455.,16.,-224.)):
		var rule = roads.approaches.get(index)
		if rule and rule.end in ["62486064","62563769"] and rule.dir.z < -.95:
			rule.setback = maxf(14.65, rule.setback)


func invalidate():
	for probe in probes.values():
		probe.queue_free()
	probes.clear()


func attach(chunk, key):
	if key == "-3_1":
		chunk.add_child(fronts.instantiate())
	# Only static geometry goes into the capture. Lighting is sampled at refresh.
	for mesh in chunk.find_children("*", "GeometryInstance3D", true, false):
		if mesh is MeshInstance3D or mesh is MultiMeshInstance3D:
			mesh.layers |= STATIC_LAYER
		if raster_only or not mesh is MeshInstance3D or mesh.mesh == null:
			continue
		for i in mesh.mesh.get_surface_count():
			var mat = mesh.mesh.surface_get_material(i)
			if mat is ShaderMaterial and mat.shader in [
				preload("res://ann_arbor/pavement.gdshader"),
				preload("res://ann_arbor/city_walls.gdshader"),
				preload("res://ann_arbor/streetscape.gdshader")
			]:
				mat.set_shader_parameter("block_field", field)


func update(game):
	if absf(game.car.position.x + 455.) > 230. or absf(game.car.position.z + 200.) > 370.:
		if not probes.is_empty():
			invalidate()
		snapshots.clear()
		return
	for key in snapshots.keys():
		if not game.resident.has(key):
			snapshots.erase(key)
	for key in game.resident:
		var chunk = game.resident[key]
		if snapshots.get(key) != chunk.get_instance_id():
			if not chunk.has_meta("liberty"):
				attach(chunk, key)
				chunk.set_meta("liberty", true)
			snapshots[key] = chunk.get_instance_id()
	if game.preset < 2:
		invalidate()
		return
	# Anchors follow the Main Street tangent. The blend band overlaps the
	# adjacent box and falls back to sky at either end of this pilot.
	for north in [85, 137, 189, 241, 293, 345, 397]:
		var p = Vector3(-455.8 + .070 * (north - 191), 18.8, -north)
		var distance = p.distance_squared_to(game.car.position)
		if distance > 98.*98. and probes.has(north):
			probes[north].queue_free()
			probes.erase(north)
		if distance > 78.*78. or probes.has(north) or not game.resident.has(game.cell_key(p)):
			continue
		if game.resident.size() < 15 or not game.pending.is_empty():
			continue
		var probe = ReflectionProbe.new()
		probe.position = p
		probe.size = Vector3(46., 26., 72.)
		probe.origin_offset = Vector3(0, -.6, 0)
		probe.box_projection = true
		probe.blend_distance = 9.
		probe.cull_mask = STATIC_LAYER
		probe.max_distance = 88.
		probe.ambient_mode = ReflectionProbe.AMBIENT_DISABLED
		probe.update_mode = ReflectionProbe.UPDATE_ONCE
		game.add_child(probe)
		probes[north] = probe


# The surveyed mast is diagonal. Its existing lenses serve cross traffic.
# Add a northbound head on the same support with the Main Street phase.
var head
var main_lens
var shop_lights = []
var traffic_beams = []


func box(parent, size, position, color):
	var node = MeshInstance3D.new()
	var mesh = BoxMesh.new()
	mesh.size = size
	var paint = StandardMaterial3D.new()
	paint.albedo_color = Color(color)
	mesh.material = paint
	node.mesh = mesh
	node.position = position
	parent.add_child(node)
	return node


func installation(game):
	var fixture = game.roads.fixtures["62486064"]
	head = Node3D.new()
	game.add_child(head)
	head.position = fixture.origin
	head.rotation.y = -.07
	box(head,Vector3(3.3,.089,.089),Vector3(-1.56,.58,0),"#6f726c")
	box(head,Vector3(.067,.25,.067),Vector3(-3.1,.49,0),"#6f726c")
	box(head,Vector3(.46,1.09,.27),Vector3(-3.1,-.09,0),"#d8a332")
	box(head,Vector3(.40,1.03,.03),Vector3(-3.1,-.09,.143),"#1a1c1b")
	for i in 3:
		var lens = MeshInstance3D.new()
		head.add_child(lens)
		lens.mesh = game.roads.signal_mesh
		lens.scale.z = .41
		lens.position = Vector3(-3.1,.3*(i-1)-.09,.161)
		lens.material_override = StandardMaterial3D.new()
		lens.material_override.albedo_color = Color("#0d1010")
		box(head,Vector3(.29,.032,.19),lens.position+Vector3(0,.124,.082),"#282724")
	main_lens = MeshInstance3D.new()
	head.add_child(main_lens)
	main_lens.mesh = game.roads.signal_mesh
	main_lens.scale.z = .45
	for p in [Vector3(-444.,18.7,-204.),Vector3(-446.,18.6,-177.),Vector3(-467.,19.,-202.)]:
		var light = OmniLight3D.new()
		game.add_child(light)
		light.position = p
		light.omni_range = 6.4
		light.light_color = Color("#ffb765")
		shop_lights.append(light)
	for i in 3:
		var lamp = SpotLight3D.new()
		game.add_child(lamp)
		lamp.spot_range = 24.
		lamp.spot_angle = 32.
		lamp.light_energy = 3.2
		lamp.light_color = Color("#fff2dc")
		lamp.visible = false
		traffic_beams.append(lamp)


func lights(game):
	if not head:
		installation(game)
	head.visible = head.position.distance_squared_to(game.car.position) < 105.*105.
	var phase = game.roads.light("62486064",Vector3.FORWARD)
	main_lens.material_override = game.roads.signal_materials[phase]
	main_lens.position = Vector3(-3.1,.3*(phase-1)-.09,.184)
	var night = game.weather in [3,8,9,10]
	for light in shop_lights:
		light.visible = night and head.visible
		light.light_energy = 1.28
	var i = 0
	if night and game.preset >= 2:
		for npc in game.roads.fleets:
			if npc.active and npc.node.position.distance_squared_to(game.car.position) < 42.*42.:
				var lamp = traffic_beams[i]
				lamp.visible = true
				lamp.global_transform = npc.node.global_transform * Transform3D(
					Basis.from_euler(Vector3(-.08,PI,0)),Vector3(0,.70,2.48)
				)
				i += 1
				if i == traffic_beams.size():
					break
	for j in range(i,traffic_beams.size()):
		traffic_beams[j].visible = false
