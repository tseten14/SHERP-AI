extends SceneTree

const Store = preload("res://world/store.gd")
const COUNT = Store.COUNT

func _initialize():
	call_deferred("prepare")

func box(parent, pos, size, material):
	var mesh := BoxMesh.new()
	mesh.size = size
	mesh.material = material
	var obj := MeshInstance3D.new()
	obj.mesh = mesh
	parent.add_child(obj)
	obj.owner = parent
	obj.position = pos
	return obj

func material(color: Color) -> StandardMaterial3D:
	var mat := StandardMaterial3D.new()
	mat.albedo_color = color
	return mat

# The same vertex buffer supplies both the 12-sided and 4-sided pole.
func pole_indices(stride: int) -> PackedInt32Array:
	var indices := PackedInt32Array()
	for k in range(0,12,stride):
		var next = (k+stride)%12
		indices.append_array([k,k+12,next,next,k+12,next+12])
	return indices

func street_poles(chunk: Node3D):
	var vertices := PackedVector3Array()
	var normals := PackedVector3Array()
	for h in [0,4]:
		for k in 12:
			var normal = Vector3(cos(k*TAU/12),0,sin(k*TAU/12))
			vertices.append(normal*.13 + Vector3.UP*h)
			normals.append(normal)
	var arrays := []
	arrays.resize(Mesh.ARRAY_MAX)
	arrays[Mesh.ARRAY_VERTEX] = vertices
	arrays[Mesh.ARRAY_NORMAL] = normals
	arrays[Mesh.ARRAY_INDEX] = pole_indices(1)
	var pole := ArrayMesh.new()
	pole.add_surface_from_arrays(Mesh.PRIMITIVE_TRIANGLES,arrays,[],{12.0:pole_indices(3)})
	pole.surface_set_material(0,material(Color("#49535a")))
	var poles := MultiMesh.new()
	poles.transform_format = MultiMesh.TRANSFORM_3D
	poles.mesh = pole
	poles.instance_count = 4
	for i in 4:
		poles.set_instance_transform(i,Transform3D(Basis(),Vector3(-6 if i<2 else 6,0,-7 if i%2==0 else 7)))
	var mesh_instance := MultiMeshInstance3D.new()
	mesh_instance.multimesh = poles
	chunk.add_child(mesh_instance)
	mesh_instance.owner = chunk

func prepare():
	var destination = Store.chunk_path(0).get_base_dir()
	if DirAccess.make_dir_recursive_absolute(destination) != OK:
		quit(1)
		return
	var noise := FastNoiseLite.new()
	noise.seed = 41
	noise.frequency = 0.45
	var texture := Image.create_empty(128,128,true,Image.FORMAT_RGB8)
	for x in 128:
		for y in 128:
			var gray = 0.25 + noise.get_noise_2d(x,y)*0.12
			texture.set_pixel(x,y,Color(gray,gray,gray))
	texture.generate_mipmaps()
	texture.convert(Image.FORMAT_RGBA8)
	texture.compress(Image.COMPRESS_S3TC)
	var road = material(Color.WHITE)
	road.albedo_texture = ImageTexture.create_from_image(texture)
	road.uv1_scale = Vector3(4,12,1)
	var brick = material(Color("#946952"))
	var glass = material(Color("#355369"))
	var concrete = material(Color("#b3afa5"))
	var marking = material(Color("#f6ca55"))
	var cornice = material(Color("#735c52"))
	for index in COUNT:
		var chunk := Node3D.new()
		box(chunk,Vector3(0,-0.65,0),Vector3(64,1,32),material(Color("#799266")))
		box(chunk,Vector3(0,-0.1,0),Vector3(10,0.2,32),road)
		for side in [-1, 1]:
			box(chunk,Vector3(side*6.5,.025,0),Vector3(3,.15,32),concrete)
			for z in [-12,-4,4,12]:
				box(chunk,Vector3(side*.095,.009,z),Vector3(.07,.012,3.3),marking)
		var body := StaticBody3D.new()
		chunk.add_child(body)
		body.owner = chunk
		var collider := CollisionShape3D.new()
		collider.shape = BoxShape3D.new()
		collider.shape.size = Vector3(64,1,32)
		body.add_child(collider)
		collider.owner = chunk
		collider.position.y = -0.5
		for side in [-1,1]:
			for z in [-8,8]:
				var height = 6 + (index + z + 8) % 4
				box(chunk,Vector3(side*13,height/2.0,z),Vector3(9,height,10),brick)
				box(chunk,Vector3(side*13,height+.1,z),Vector3(9.25,.22,10.25),cornice)
				box(chunk,Vector3(side*8.45,1.15,z+.8),Vector3(.13,2.3,1.15),glass)
				box(chunk,Vector3(side*8.15,2.45,z+.8),Vector3(.85,.15,1.6),cornice)
		var windows := MultiMesh.new()
		windows.transform_format = MultiMesh.TRANSFORM_3D
		var pane := BoxMesh.new()
		pane.size = Vector3(.12,1.1,1.4)
		pane.material = glass
		windows.mesh = pane
		windows.instance_count = 48
		var n = 0
		for side in [-1,1]:
			for z in [-8,8]:
				for floor_height in [2,4,6]:
					for offset in [-3,-1,1,3]:
						windows.set_instance_transform(n,Transform3D(Basis(),Vector3(side*8.48,floor_height,z+offset)))
						n += 1
		var facade := MultiMeshInstance3D.new()
		facade.multimesh = windows
		facade.visibility_range_end = 72
		chunk.add_child(facade)
		facade.owner = chunk
		street_poles(chunk)
		var packed := PackedScene.new()
		var path = Store.chunk_path(index)
		var temp = path.get_basename()+".%d.tmp.scn" % OS.get_process_id()
		if packed.pack(chunk) != OK or ResourceSaver.save(packed,temp) != OK or DirAccess.rename_absolute(temp,path) != OK:
			quit(1)
			return
		chunk.free()
	print("Prepared ",COUNT," local SSD chunks in ",destination)
	quit()
