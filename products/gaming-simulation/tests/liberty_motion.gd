extends SceneTree

# Compare two skinned characters on the same 30 Hz Blender marker tracks.
# This diagnostic uses swing matching and root motion, with no IK or foot lock.
const Store = preload("res://world/store.gd")
var pairs = [
	["spine","spine1","root","lowerback"], ["spine1","chest","lowerback","upperback"],
	["chest","neck","upperback","thorax"], ["neck","head","thorax","upperneck"],
]
var lab
var actors = []
var render = false
var view
var raw = "--raw" in OS.get_cmdline_user_args()
var frame = 0


func _initialize():
	call_deferred("run")


func actor(name):
	var gltf = GLTFDocument.new()
	var state = GLTFState.new()
	var path = Store.root_path().path_join("ann-arbor/characters/"+name+".glb")
	assert(gltf.append_from_file(path,state) == OK)
	var model = gltf.generate_scene(state)
	root.add_child(model)
	var rig = model.find_children("*","Skeleton3D",true,false)[0]
	rig.reset_bone_poses()
	var hips = rig.find_bone("hips")
	var left = rig.find_bone("thigh_L")
	var right = rig.find_bone("thigh_R")
	var axis = rig.get_bone_global_rest(left).origin - rig.get_bone_global_rest(right).origin
	var map = []
	for pair in pairs:
		var a = rig.find_bone(pair[0])
		var b = rig.find_bone(pair[1])
		assert(a >= 0 and b >= 0 and rig.get_bone_parent(b) == a)
		map.append([a,b,pair[2],pair[3]])
	print("RIG ",name," ",rig.get_bone_count()," ",rig.global_transform," ",axis," ",map.size())
	var thigh = rig.get_bone_global_rest(left).origin
	var calf = rig.get_bone_global_rest(rig.find_bone("calf_L")).origin
	var foot = rig.get_bone_global_rest(rig.find_bone("foot_L")).origin
	var leg = thigh.distance_to(calf) + calf.distance_to(foot)
	return {"actor":name,"model":model,"rig":rig,"hips":hips,"map":map,"axis":axis.normalized(),"leg":leg}


func pose(person, points):
	var rig = person.rig
	rig.reset_bone_poses()
	var hip = person.hips
	var axis = points.lhipjoint - points.rhipjoint
	var to_rig = rig.global_transform.basis.inverse()
	var facing = Quaternion(person.axis,(to_rig*axis).normalized())
	rig.set_bone_pose_rotation(hip, facing*rig.get_bone_rest(hip).basis.get_rotation_quaternion())
	for pair in person.map:
		var from = rig.get_bone_global_pose(pair[0])
		var to = rig.get_bone_global_pose(pair[1])
		var bone = (to.origin-from.origin).normalized()
		var target = (to_rig*(points[pair[3]]-points[pair[2]])).normalized()
		var parent = rig.get_bone_parent(pair[0])
		var basis = rig.get_bone_global_pose(parent).basis.orthonormalized()
		var swing = Quaternion((basis.inverse()*bone).normalized(),(basis.inverse()*target).normalized())
		rig.set_bone_pose_rotation(pair[0],swing*rig.get_bone_rest(pair[0]).basis.get_rotation_quaternion())
	var ratio = person.leg/(points.lhipjoint.distance_to(points.lfemur)+points.lfemur.distance_to(points.ltibia))
	var target_root = points.root if raw else points.root*ratio
	person.model.position += target_root - (rig.global_transform*rig.get_bone_global_pose(hip).origin)
	var feet = []
	for side in ["L","R"]:
		var toe = rig.find_bone("toe_"+side)
		feet.append(rig.global_transform*rig.get_bone_global_pose(toe).origin)
	if not raw:
		# Retain vertical gait, removing only the bias relative to the lower
		# reference toe. A toe joint is a proxy, not a sole vertex.
		var offset = minf(points.lfoot.y,points.rfoot.y)*ratio - minf(feet[0].y,feet[1].y)
		person.model.position.y += offset
		feet[0].y += offset
		feet[1].y += offset
	return feet


func run():
	lab = OS.get_cmdline_user_args()[0]
	var frames = JSON.parse_string(FileAccess.get_file_as_string(lab.path_join("poses.json")))
	for side in ["L","R"]:
		var s = side.to_lower()
		pairs.append_array([
			["thigh_"+side,"calf_"+side,s+"hipjoint",s+"femur"],
			["calf_"+side,"foot_"+side,s+"femur",s+"tibia"],
			["foot_"+side,"toe_"+side,s+"tibia",s+"foot"],
			["upperarm_"+side,"forearm_"+side,s+"clavicle",s+"humerus"],
			["forearm_"+side,"hand_"+side,s+"humerus",s+"radius"]
		])
	render = DisplayServer.get_name() != "headless"
	if render:
		view = Camera3D.new()
		root.unfocusable = true
		root.mode = Window.MODE_MINIMIZED
		root.content_scale_mode = Window.CONTENT_SCALE_MODE_VIEWPORT
		root.content_scale_size = Vector2i(960,540)
		root.add_child(view)
		var sun = DirectionalLight3D.new()
		root.add_child(sun)
		sun.rotation = Vector3(-.8,.4,0.)
		sun.shadow_enabled = true
		view.environment = Environment.new()
		view.environment.background_mode = Environment.BG_COLOR
		view.environment.background_color = Color("#525459")
		view.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
		view.environment.ambient_light_color = Color.WHITE
		view.environment.ambient_light_energy = .65
		var floor_mesh = MeshInstance3D.new()
		floor_mesh.mesh = PlaneMesh.new()
		floor_mesh.mesh.size = Vector2(50,50)
		root.add_child(floor_mesh)
	for model in ["walker","hiker"]:
		actors.append(actor(model))
	for clip in ["walk","stop","turn"]:
		var samples = frames[clip]
		var previous = {}
		var stats = {}
		for person in actors:
			stats[person.actor] = {"min_y":1.,"slip":[]}
		for row in samples:
			var points = {}
			for key in row:
				var a = row[key]
				points[key] = Vector3(a[0],a[1],a[2])
			for i in actors.size():
				var person = actors[i]
				var feet = pose(person,points)
				var record = stats[person.actor]
				for j in 2:
					var pos = feet[j]
					var ref = points["lfoot" if j == 0 else "rfoot"]
					var key = i*2+j
					record.min_y = minf(record.min_y,pos.y)
					if previous.has(key) and ref.y < .085 and ref.distance_to(previous[key][1]) < .006:
						var delta = pos-previous[key][0]
						record.slip.append(Vector2(delta.x,delta.z).length()*30.)
					previous[key] = [pos,ref]
				person.model.position.x += (i-.5)*1.32
			if render:
				view.position = points.root + Vector3(1.4,.28,2.55)
				view.look_at(points.root)
				view.fov = 47.
				await process_frame
				RenderingServer.force_draw(false)
				assert(root.get_texture().get_image().save_jpg(lab.path_join("%04d.jpg"%frame),.94)==OK)
			frame += 1
		for name in stats:
			var result = stats[name]
			result.slip.sort()
			print("TRIAL ",clip," ",name," frames ",samples.size()," min toe y ",result.min_y,
				" low-motion samples ",result.slip.size()," median m/s ",
				result.slip[result.slip.size()>>1] if result.slip else null)
	quit(0)
