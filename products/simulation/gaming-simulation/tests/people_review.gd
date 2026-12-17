extends SceneTree

# Native, opt-in inspection of the actual Free Roam pool. Use one output
# directory per build. No roster, game state or preferences are written.
# --path native --script ../tests/people_review.gd -- /absolute/local/output
const People = preload("res://free_roam/people.gd")
const Store = preload("res://world/store.gd")
const SIZE = Vector2i(1920, 1080)
const DT = 1. / 60.
var people = People.new()
var camera = Camera3D.new()
var output: String
var files = []


func _initialize():
	call_deferred("run")


func stage():
	root.content_scale_mode = Window.CONTENT_SCALE_MODE_VIEWPORT
	root.content_scale_size = SIZE
	root.content_scale_aspect = Window.CONTENT_SCALE_ASPECT_KEEP
	root.msaa_3d = Viewport.MSAA_4X
	root.positional_shadow_atlas_size = 2048
	var env = Environment.new()
	env.background_mode = Environment.BG_COLOR
	env.background_color = Color("#acb8c2")
	env.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	env.ambient_light_color = Color("#dbe8ff")
	env.ambient_light_energy = .68
	env.tonemap_mode = Environment.TONE_MAPPER_FILMIC
	env.ssao_enabled = true
	env.ssao_radius = .28
	env.ssao_intensity = 1.15
	camera.environment = env
	camera.near = .04
	camera.far = 32.
	root.add_child(camera)
	camera.make_current()
	var key = DirectionalLight3D.new()
	key.light_color = Color("#fff0dd")
	key.light_energy = 1.35
	key.light_angular_distance = 2.5
	key.shadow_enabled = true
	key.directional_shadow_max_distance = 14.
	key.shadow_bias = .01
	key.shadow_normal_bias = .6
	key.rotation_degrees = Vector3(-41, -34, 0)
	root.add_child(key)
	var rim = DirectionalLight3D.new()
	rim.light_color = Color("#daedff")
	rim.light_energy = .63
	rim.rotation_degrees = Vector3(-22, 142, 0)
	root.add_child(rim)
	var floor_mesh = MeshInstance3D.new()
	var plane = PlaneMesh.new()
	plane.size = Vector2(48., 48.)
	var material = StandardMaterial3D.new()
	material.albedo_color = Color("#969d9e")
	material.roughness = .95
	plane.material = material
	floor_mesh.mesh = plane
	root.add_child(floor_mesh)


func frame_view(center, distance, height):
	camera.position = center + Vector3(0., 1.52 - center.y, distance)
	camera.look_at(center)
	camera.fov = rad_to_deg(2. * atan(height / (2. * distance)))


func lineup(first, count, moving):
	for a in people.agents:
		var i = a.id - first
		a.node.visible = i >= 0 and i < count
		if not a.node.visible:
			continue
		var heading = [.54, -.08, -.73, .27][i]
		if moving:
			heading = [.72, 1.25, -.43][i]
		a.node.position = Vector3((i - .5 * (count - 1)) * 1.06, 0., 0.)
		a.orient = true
		people._face(a, Vector3(sin(heading), 0., cos(heading)), DT)
		people.walking(a, moving)
		# Run the same manual pose clock as the game. Let transitions
		# settle before evaluating either the outfit or the silhouette.
		for tick in 34:
			people._pose(a, DT, 1.)
	frame_view(Vector3(0., .92, 0.), 4.8, 2.22 if count <= 3 else 2.56)


func capture(label):
	# Allow the skeleton, shadows and screen-space occlusion to settle.
	for i in 4:
		await RenderingServer.frame_post_draw
	var image = root.get_texture().get_image()
	if not image or image.get_size() != SIZE:
		push_error("Expected a 1920 x 1080 native pedestrian review")
		return false
	var filename = label + ".png"
	if image.save_png(output.path_join(filename)) != OK:
		push_error("Failed to write " + filename)
		return false
	files.append(filename)
	return true


func review():
	lineup(0, 3, false)
	if not await capture("idle"):
		return false
	for i in 3:
		var a = people.agents[i]
		var skeleton = a.rig.find_children("*", "Skeleton3D", true, false)[0]
		var head = skeleton.find_bone("head")
		if head < 0:
			push_error("Missing head joint on actor %d" % i)
			return false
		for other in people.agents:
			other.node.visible = other.id == i
		var center = skeleton.global_transform * skeleton.get_bone_global_pose(head).origin
		frame_view(center - Vector3.UP * .085, 1.57, .68)
		if not await capture("portrait-%02d" % i):
			return false
	lineup(0, 3, true)
	if not await capture("walk"):
		return false
	for first in range(0, people.agents.size(), 4):
		lineup(first, 4, false)
		if not await capture("roster-%02d" % first):
			return false
	return true


func run():
	var args = OS.get_cmdline_user_args()
	if (
		args.size() not in [1, 2]
		or not args[0].is_absolute_path()
		or DisplayServer.get_name() == "headless"
	):
		push_error("Run with a native viewport and one absolute review output directory")
		quit(1)
		return
	output = args[0]
	if DirAccess.make_dir_recursive_absolute(output) != OK:
		push_error("Cannot create the review directory")
		quit(1)
		return
	var city = Store.root_path().path_join("ann-arbor")
	var catalog = JSON.parse_string(FileAccess.get_file_as_string(city.path_join("free-roam.json")))
	stage()
	root.add_child(people)
	var assets = args[1] if args.size() == 2 else city.path_join(catalog.directory)
	people.setup(assets, city, null, null)
	var passed = await review()
	print("PEOPLE_REVIEW ", JSON.stringify({"files": files, "actors": people.agents.size()}))
	people.free()
	quit(0 if passed else 1)
