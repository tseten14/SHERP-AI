extends SceneTree
# Authoring only. Preserve the three catalog entries referenced by older launchers.
const PAIRS = {"walker": "cyclist", "hiker": "", "pedestrian": "worker"}


func _initialize():
	call_deferred("bake")


func mipped(texture: Texture2D, normal := false):
	var pixels = texture.get_image()
	if pixels.is_compressed():
		pixels.decompress()
	pixels.convert(Image.FORMAT_RGB8)
	pixels.generate_mipmaps(normal)
	if normal:
		pixels.compress(Image.COMPRESS_S3TC, Image.COMPRESS_SOURCE_NORMAL)
	return ImageTexture.create_from_image(pixels)


# Correct the source envelope at the jaw before generating LODs. The lower
# face was pulled toward the clavicles when turning the head. Leave the eyes
# animated, and feather the transition behind the chin into the neck.
func tailor(arrays, skin: Skin, skeleton: Skeleton3D):
	var positions: PackedVector3Array = arrays[Mesh.ARRAY_VERTEX]
	var bones: PackedInt32Array = arrays[Mesh.ARRAY_BONES]
	var weights: PackedFloat32Array = arrays[Mesh.ARRAY_WEIGHTS]
	var features = PackedColorArray()
	features.resize(positions.size())
	var measurements = PackedVector2Array()
	measurements.resize(positions.size())
	var head = skeleton.get_bone_global_rest(skeleton.find_bone("head")).origin
	var binding = -1
	var slots = {}
	var hands = {}
	var eyelid = {}
	var normals: PackedVector3Array = arrays[Mesh.ARRAY_NORMAL]
	for i in skin.get_bind_count():
		var name = String(skin.get_bind_name(i))
		if name.is_empty():
			name = skeleton.get_bone_name(skin.get_bind_bone(i))
		slots[name] = i
		if name == "head":
			binding = i
	if binding < 0 or bones.size() != positions.size() * 4:
		return false
	for side in ["L", "R"]:
		hands[side] = skeleton.get_bone_global_rest(skeleton.find_bone("hand_" + side)).origin
		eyelid[side] = skeleton.get_bone_global_rest(skeleton.find_bone("eye_" + side)).origin
	for i in positions.size():
		var point = positions[i]
		var lateral = absf(point.x)
		var h = point.y - head.y
		measurements[i] = Vector2(h, lateral)
		var side = "L" if point.x > 0 else "R"
		# A few vertices on the outside seam followed the opposite thigh.
		# Preserve the blended inseam and the original knee flexion.
		if point.y < .90 and lateral > .045:
			var other = "R" if side == "L" else "L"
			for k in range(i * 4, i * 4 + 4):
				if bones[k] == slots["thigh_" + other]:
					bones[k] = slots["thigh_" + side]
		# Bend the fingers in a relaxed arc from the knuckles. These clips
		# never grasp objects. Keep fingertips together with the hand instead
		# of letting the source's inverted distal joints break the silhouette.
		if lateral > .47:
			var sign_x = signf(point.x)
			var tangent = Vector3(.64 * sign_x, -.70, .31).normalized()
			var d = (point - hands[side]).dot(tangent) - .075
			if d > 0.:
				var angle = minf(d * 5.4, .50)
				var bend = Basis(Vector3.BACK, -sign_x * angle)
				point += (bend * tangent - tangent) * d
				normals[i] = Basis(Vector3.BACK, -sign_x * angle * 1.6) * normals[i]
				for k in range(4):
					bones[4 * i + k] = slots["hand_" + side]
					weights[4 * i + k] = 1. if k == 0 else 0.
		# Relax the lid opening around each eyeball without moving the pupils.
		var eye = point - eyelid[side]
		features[i] = Color(
			clampf(point.z * 5. + .4, 0., 1.), float(bones[i * 4] == slots["eye_" + side]), 0.
		)
		if absf(eye.x) < .021 and absf(eye.y) < .022 and eye.z > .006:
			var lid = 1. - smoothstep(.010, .021, absf(eye.x))
			lid *= 1. - smoothstep(.008, .022, absf(eye.y))
			if bones[i * 4] != slots["eye_" + side]:
				point.y -= (eye.y * .21 + .0008) * lid
				point.z += .00045 * lid
		if h < .018 and h > -.110 and lateral < .10:
			var jaw = smoothstep(-.108, -.069, h) * smoothstep(.003, .063, point.z)
			jaw *= 1. - smoothstep(.071, .095, lateral)
			if jaw > 0.:
				var slot = i * 4
				for k in range(i * 4, i * 4 + 4):
					if bones[k] == binding:
						slot = k
						break
					if weights[k] < weights[slot]:
						slot = k
				var total = 0.
				for k in range(i * 4, i * 4 + 4):
					weights[k] *= 1. - jaw
					total += weights[k]
				bones[slot] = binding
				weights[slot] += 1. - total
		# Relax the square shoulder silhouette of the source A-pose.
		var sleeve = smoothstep(.07, .22, lateral) * (1. - smoothstep(.24, .42, lateral))
		sleeve *= smoothstep(-.35, -.153, h)
		point.y -= .038 * sleeve
		point.x *= 1. - .038 * sleeve
		positions[i] = point
	arrays[Mesh.ARRAY_VERTEX] = positions
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_BONES] = bones
	arrays[Mesh.ARRAY_WEIGHTS] = weights
	arrays[Mesh.ARRAY_TEX_UV2] = measurements
	arrays[Mesh.ARRAY_COLOR] = features
	return true


# Keep hips, leg keys and foot plants unchanged. The original walk put
# the head behind the pelvis and held both wrists out in front. Centre
# the arm swing about the hips and keep the gaze near the horizon.
func posture(player: AnimationPlayer):
	for name in ["idle", "look_around", "walk"]:
		var motion = player.get_animation(name)
		var moving = name == "walk"
		for track in motion.get_track_count():
			if motion.track_get_type(track) != Animation.TYPE_ROTATION_3D:
				continue
			var bone = str(motion.track_get_path(track)).get_slice(":", 1)
			var correction: Quaternion
			match bone:
				"spine":
					correction = Quaternion(Vector3.RIGHT, .16 if moving else .075)
				"head":
					correction = Quaternion(Vector3.RIGHT, -.095 if moving else -.046)
				"upperarm_L", "upperarm_R":
					var axis = Vector3.UP if bone.ends_with("_L") else Vector3.DOWN
					correction = Quaternion(axis, .135 if moving else .185)
				"forearm_L", "forearm_R":
					correction = Quaternion(Vector3.RIGHT, -.055 if moving else -.105)
				_:
					continue
			for k in motion.track_get_key_count(track):
				var q = motion.track_get_key_value(track, k)
				motion.track_set_key_value(track, k, (correction * q).normalized())


func character(file: String, role: String):
	var doc = GLTFDocument.new()
	var state = GLTFState.new()
	if doc.append_from_file(file.path_join(role + ".glb"), state, 8) != OK:
		return null
	var rig = doc.generate_scene(state)
	var actor: MeshInstance3D = rig.find_children("*", "MeshInstance3D", true, false)[0]
	var skeleton: Skeleton3D = rig.find_children("*", "Skeleton3D", true, false)[0]
	posture(rig.find_children("*", "AnimationPlayer", true, false)[0])
	var arrays = actor.mesh.surface_get_arrays(0)
	if not tailor(arrays, actor.skin, skeleton):
		push_error("Unexpected weights for " + role)
		rig.free()
		return null
	var mat = actor.mesh.surface_get_material(0)
	if not (mat.albedo_texture and mat.normal_texture and mat.roughness_texture):
		push_error("Missing PBR maps for " + role)
		rig.free()
		return null
	mat.albedo_texture = mipped(mat.albedo_texture)
	mat.normal_texture = mipped(mat.normal_texture, true)
	mat.roughness_texture = mipped(mat.roughness_texture)
	var importer = ImporterMesh.new()
	importer.add_surface(Mesh.PRIMITIVE_TRIANGLES, arrays, [], {}, mat)
	var poses = []
	for i in actor.skin.get_bind_count():
		var bone = skeleton.find_bone(actor.skin.get_bind_name(i))
		if bone < 0:
			bone = actor.skin.get_bind_bone(i)
		poses.append(skeleton.get_bone_global_rest(bone) * actor.skin.get_bind_pose(i))
	importer.generate_lods(60., 25., poses)
	actor.mesh = importer.get_mesh()
	var levels = importer.get_surface_lod_count(0)
	print(
		role, " ", arrays[Mesh.ARRAY_INDEX].size() / 3, " triangles, ", levels, " distance levels"
	)
	if levels < 2:
		push_error("No usable distance levels")
		rig.free()
		return null
	preload("res://free_roam/eyewear_bake.gd").add(rig, role)
	preload("res://free_roam/knit_cap_bake.gd").add(rig, role)
	rig.set_meta("costume", role)
	var packed = PackedScene.new()
	var error = packed.pack(rig)
	rig.free()
	return packed if error == OK else null


func bake():
	var args = OS.get_cmdline_user_args()
	if args.size() != 2 or DirAccess.make_dir_recursive_absolute(args[1]) != OK:
		quit(1)
		return
	for role in PAIRS:
		var packed = character(args[0], role)
		if not packed:
			quit(1)
			return
		if PAIRS[role]:
			var alternate = character(args[0], PAIRS[role])
			if not alternate:
				quit(1)
				return
			packed.set_meta("alternate", alternate)
		var dest = args[1].path_join(role + ".scn")
		if (
			ResourceSaver.save(
				packed, dest, ResourceSaver.FLAG_BUNDLE_RESOURCES | ResourceSaver.FLAG_COMPRESS
			)
			!= OK
		):
			quit(1)
			return
	quit()
