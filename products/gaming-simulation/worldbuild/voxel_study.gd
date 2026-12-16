extends SceneTree

func _initialize():
	var dest = OS.get_environment("SHERPAI_GAME_DATA").path_join("ann-arbor/terrain")
	var values = FileAccess.get_file_as_bytes(dest.path_join("terrain3d.f32")).to_float32_array()
	var voxels = VoxelBuffer.new()
	voxels.create(36,36,36)
	voxels.set_channel_depth(VoxelBuffer.CHANNEL_SDF,VoxelBuffer.DEPTH_32_BIT)
	var datum = values[200*512+200]
	# Four-metre voxels sample the same projected DEM as the surface world.
	for z in 36:
		for x in 36:
			var surface = (values[(200+z)*512+200+x]-datum)/4.0 + 16.0
			for y in 36:
				voxels.set_voxel_f(y-surface,x,y,z,VoxelBuffer.CHANNEL_SDF)
	var mesher = VoxelMesherTransvoxel.new()
	var mesh = mesher.build_mesh(voxels,[])
	if mesh == null or mesh.get_surface_count()==0:
		quit(1)
		return
	var collider = mesh.create_trimesh_shape()
	if collider == null or ResourceSaver.save(mesh,dest.path_join("campus-voxel-study.res")) != OK:
		quit(1)
		return
	print("USGS surface study: ",mesh.get_faces().size()/3," triangles, four-metre voxels, local datum ",datum)
	quit()
