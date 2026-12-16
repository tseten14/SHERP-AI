extends SceneTree


func _initialize():
	call_deferred("bake")


func bake():
	var args = OS.get_cmdline_user_args()
	var dir = args[0]
	if args.size() == 3 and args[2] == "--navigation-only":
		bake_navigation(dir, args[1])
		return
	for name in [
		"sedan-detail",
		"suv",
		"pickup",
		"sedan-detail-far",
		"suv-far",
		"pickup-far",
		"walker",
		"pedestrian",
		"hiker"
	]:
		var source = (
			dir.get_base_dir().path_join("characters")
			if name in ["walker", "pedestrian", "hiker"]
			else dir
		)
		var state = GLTFState.new()
		var doc = GLTFDocument.new()
		if doc.append_from_file(source.path_join(name + ".glb"), state, 8) != OK:
			quit(1)
			return
		var model = doc.generate_scene(state)
		var packed = PackedScene.new()
		if (
			packed.pack(model) != OK
			or (
				ResourceSaver.save(
					packed,
					dir.path_join(name + ".scn"),
					ResourceSaver.FLAG_BUNDLE_RESOURCES | ResourceSaver.FLAG_COMPRESS
				)
				!= OK
			)
		):
			quit(1)
			return
		model.free()
	bake_navigation(dir, dir)


func bake_navigation(dir, source):
	var nav_polygons = 0
	for file in DirAccess.get_files_at(source):
		if not file.ends_with(".faces"):
			continue
		var bytes = FileAccess.get_file_as_bytes(source.path_join(file))
		var src = NavigationMeshSourceGeometryData3D.new()
		src.add_faces(bytes.to_vector3_array(), Transform3D.IDENTITY)
		var nav = NavigationMesh.new()
		nav.cell_size = .25
		nav.cell_height = .125
		nav.agent_radius = .25
		nav.agent_height = 1.625
		nav.agent_max_climb = .375
		nav.region_min_size = 1.
		nav.edge_max_length = 8.
		nav.border_size = 2.
		nav.filter_baking_aabb = AABB(Vector3(-2, -48, -162), Vector3(164, 176, 164))
		NavigationServer3D.bake_from_source_geometry_data(nav, src)
		if nav.get_polygon_count() == 0 and source != dir:
			continue
		nav_polygons += nav.get_polygon_count()
		if ResourceSaver.save(nav, dir.path_join(file.get_basename() + ".res")) != OK:
			quit(1)
			return
	if nav_polygons == 0:
		push_error("No walkable polygons survived the Recast bake")
		quit(1)
		return
	print("Recast polygons ", nav_polygons)
	quit()
