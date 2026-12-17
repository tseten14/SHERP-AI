extends SceneTree

func _initialize():
	call_deferred("run")

func run():
	var terrain = VoxelTerrain.new()
	var generator = VoxelGeneratorFlat.new()
	terrain.generator = generator
	terrain.mesher = VoxelMesherTransvoxel.new()
	terrain.generate_collisions = true
	root.add_child(terrain)
	var viewer = VoxelViewer.new()
	viewer.view_distance = 32
	root.add_child(viewer)
	var ray = PhysicsRayQueryParameters3D.create(Vector3(5,12,5), Vector3(5,-12,5))
	var before = INF
	for frame in 480:
		await physics_frame
		var hit = root.world_3d.direct_space_state.intersect_ray(ray)
		if hit.is_empty():
			continue
		if before == INF:
			before = hit.position.y
			var tool = terrain.get_voxel_tool()
			tool.channel = VoxelBuffer.CHANNEL_SDF
			tool.mode = VoxelTool.MODE_REMOVE
			tool.do_sphere(Vector3(5,before,5), 4)
		elif hit.position.y < before - 2:
			print("Voxel collider height before and after excavation ", before, " ", hit.position.y)
			quit(0)
			return
	push_error("Voxel collider did not update")
	quit(1)
