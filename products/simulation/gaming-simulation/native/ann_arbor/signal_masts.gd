extends RefCounted

var mast = CylinderMesh.new()
var arm = CylinderMesh.new()
var hanger = CylinderMesh.new()
var faceplate = BoxMesh.new()
var housing = BoxMesh.new()
var lens = SphereMesh.new()

func finish(hex_color):
	var mat = StandardMaterial3D.new()
	mat.albedo_color = Color(hex_color)
	mat.roughness = .57
	return mat

func _init():
	mast.height = 6.
	mast.top_radius = .095
	mast.bottom_radius = .17
	mast.radial_segments = 12
	mast.rings = 1
	mast.material = finish("#737775")
	arm.height = 4.4
	arm.top_radius = .05
	arm.bottom_radius = .09
	arm.rings = 1
	arm.radial_segments = 10
	arm.material = mast.material
	hanger.height = .40
	hanger.top_radius = .05
	hanger.bottom_radius = .05
	hanger.rings = 1
	hanger.radial_segments = 8
	hanger.material = mast.material
	faceplate.size = Vector3(.36,.99,.04)
	faceplate.material = finish("#363934")
	housing.size = Vector3(.41,1.05,.29)
	housing.material = finish("#ad842b")
	lens.height = .22
	lens.radius = .11
	lens.rings = 4
	lens.radial_segments = 12
	lens.material = finish("#302e29")

func apply(root, entries, furniture):
	var poles = []
	var arms = []
	var heads = []
	var hangers = []
	var faces = []
	var lenses = []
	for entry in entries:
		if not entry.get("mast",false): continue
		var p = entry.position
		var frame = Transform3D(Basis(Vector3.UP,entry.yaw),Vector3(p[0],p[1],p[2]))
		# Keep the support beside the service cabinet and hang the signal over the approach.
		frame = frame.translated_local(Vector3(.73,0,0))
		poles.append(frame.translated_local(Vector3(0,3,0)))
		arms.append(frame.translated_local(Vector3(0,5.81,2.12)).rotated_local(Vector3.RIGHT,1.47))
		hangers.append(frame.translated_local(Vector3(0,5.89,4.23)))
		var head = frame.translated_local(Vector3(0,5.24,4.23)).rotated_local(Vector3.UP,PI/2)
		faces.append(head.translated_local(Vector3(0,0,.154)))
		faces.append(head.translated_local(Vector3(0,0,-.154)))
		heads.append(head)
		for y in [-.3,0,.3]:
			for side in [-1,1]:
				lenses.append(head.translated_local(Vector3(0,y,side*.18)).scaled_local(Vector3(1,1,.44)))
	furniture.instances(root,mast,poles,"SignalSupports",130.)
	furniture.instances(root,arm,arms,"SignalArms",130.)
	furniture.instances(root,hanger,hangers,"SignalHangers",130.)
	furniture.instances(root,faceplate,faces,"SignalBackplates",115.)
	furniture.instances(root,housing,heads,"SignalHousings",130.)
	furniture.instances(root,lens,lenses,"SignalLenses",85.)
