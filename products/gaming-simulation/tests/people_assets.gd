extends SceneTree

# Verify the installed full-detail catalog, including the two nested scenes.
const Wardrobe = preload("res://free_roam/wardrobe.gd")
const Store = preload("res://world/store.gd")
var meshes = {}
var failures = []
var looks = {}
var triangles = {}
var accessories = {"Shades": 0, "Frames": 0, "KnitCap": 0}


func _initialize():
	call_deferred("run")


func expect(ok, reason):
	if not ok:
		failures.append(reason)


func inspect_mesh(actor, role):
	var arrays = actor.mesh.surface_get_arrays(0)
	var points = arrays[Mesh.ARRAY_VERTEX]
	triangles[role] = arrays[Mesh.ARRAY_INDEX].size() / 3
	expect(triangles[role] >= 27000, role + " close geometry")
	for channel in [Mesh.ARRAY_COLOR, Mesh.ARRAY_TEX_UV2]:
		expect(arrays[channel] and arrays[channel].size() == points.size(), role + " missing masks")
	var material = actor.material_override
	var sizes = {"color_map": 2048, "normal_map": 1024, "surface_map": 512}
	for key in sizes:
		var texture = material.get_shader_parameter(key)
		var size = sizes[key]
		expect(texture.get_size() == Vector2(size, size), role + " size " + key)
		expect(texture.get_image().has_mipmaps(), role + " mips " + key)
	var skeleton = actor.get_node(actor.skeleton)
	var names = []
	for i in actor.skin.get_bind_count():
		var name = str(actor.skin.get_bind_name(i))
		if name.is_empty():
			name = str(skeleton.get_bone_name(actor.skin.get_bind_bone(i)))
		names.append(name)
	var weights = arrays[Mesh.ARRAY_WEIGHTS]
	var joints = arrays[Mesh.ARRAY_BONES]
	for i in points.size():
		var v = points[i]
		var wrong = "thigh_R" if v.x > 0 else "thigh_L"
		var total = 0.
		for j in range(i * 4, i * 4 + 4):
			total += weights[j]
			if v.y < .90 and absf(v.x) > .045 and weights[j] > .001 and names[joints[j]] == wrong:
				failures.append(role + " distorted trouser seam")
				return
		if absf(total - 1.) > .001:
			failures.append(role + " invalid weights")
			return


func check_posture(rig, actor, role):
	var skeleton = actor.get_node(actor.skeleton)
	var player = rig.find_children("*", "AnimationPlayer", true, false)[0]
	for clip in ["idle", "walk"]:
		player.play(clip, 0.)
		var head_lead = 0.
		var wrists = 0.
		for step in 10:
			player.seek(.1 * step, true)
			var hip = skeleton.get_bone_global_pose(skeleton.find_bone("hips")).origin
			var head = skeleton.get_bone_global_pose(skeleton.find_bone("head")).origin
			head_lead += head.z - hip.z
			for side in ["L", "R"]:
				var joint = skeleton.find_bone("hand_" + side)
				wrists += skeleton.get_bone_global_pose(joint).origin.z - hip.z
		expect(head_lead / 10. > 0. and head_lead / 10. < .09, role + " torso lean " + clip)
		expect(absf(wrists / 20.) < .10, role + " wrist position " + clip)


func run():
	var city = Store.root_path().path_join("ann-arbor")
	var catalog = JSON.parse_string(FileAccess.get_file_as_string(city.path_join("free-roam.json")))
	var wardrobe = Wardrobe.new(city.path_join(catalog.directory))
	for i in 16:
		var rig = wardrobe.create(i)
		root.add_child(rig)
		var role = str(rig.get_meta("costume", "legacy"))
		var actors = rig.find_children("*", "MeshInstance3D", true, false).filter(
			func(n): return n.skin != null
		)
		if not actors.size() == 1 or not actors[0].material_override is ShaderMaterial:
			failures.append("Missing tailored rig %d" % i)
			rig.free()
			continue
		var actor = actors[0]
		var cloth = actor.material_override
		looks[[role, cloth.get_shader_parameter("jacket"), cloth.get_shader_parameter("trousers")]] = true
		if not meshes.has(role):
			meshes[role] = actor.mesh
			inspect_mesh(actor, role)
			check_posture(rig, actor, role)
		else:
			expect(meshes[role] == actor.mesh, role + " duplicated geometry")
		for key in accessories:
			var item = rig.find_child(key, true, false)
			if item and item.visible:
				accessories[key] += 1
				var mount = item.get_parent()
				expect(
					mount is BoneAttachment3D and mount.bone_name == "head",
					role + " loose headwear"
				)
		rig.free()
	expect(meshes.size() == 5 and looks.size() == 16, "incomplete wardrobe")
	expect(accessories == {"Shades": 3, "Frames": 3, "KnitCap": 3}, "missing accessories")
	print(
		"PEOPLE_ASSETS ",
		JSON.stringify(
			{
				"triangles": triangles,
				"looks": looks.size(),
				"accessories": accessories,
				"failures": failures
			}
		)
	)
	quit(0 if failures.is_empty() else 1)
