extends SceneTree

# Take curb-level inspection views of actual, unmodified Free Roam agents.
# Move the camera only after the normal spawn, navigation and pose updates.
var game
var destination
var saved = 0


func _initialize():
	call_deferred("run")


func run():
	var args = OS.get_cmdline_user_args()
	if args.size() != 1 or not args[0].is_absolute_path() or DisplayServer.get_name() == "headless":
		quit(1)
		return
	destination = args[0]
	if DirAccess.make_dir_recursive_absolute(destination) != OK:
		quit(1)
		return
	root.content_scale_size = Vector2i(1920, 1080)
	root.content_scale_mode = Window.CONTENT_SCALE_MODE_VIEWPORT
	root.content_scale_aspect = Window.CONTENT_SCALE_ASPECT_KEEP
	game = load("res://free_roam/game.tscn").instantiate()
	root.add_child(game)
	game.set_graphics(4)
	for frame in 1800:
		await physics_frame
		if game.active and game.playable_reported and game.people.animated_steps > 1700:
			break
	if not game.active or game.player_session:
		game.shutdown(1)
		return
	game.process_mode = Node.PROCESS_MODE_DISABLED
	game.hud.hide()
	game.map_panel.hide()
	game.credits.hide()
	game.eye.fov = 34.
	var state = root.world_3d.direct_space_state
	for actor in game.people.agents:
		if not actor.node.visible or not actor.walking:
			continue
		var subject = actor.rig.global_position + Vector3.UP * .95
		var heading = actor.rig.global_basis.z.normalized()
		for angle in [.46, -.46, .08]:
			var view = subject + heading.rotated(Vector3.UP, angle) * 3.85 + Vector3.UP * .46
			var ray = PhysicsRayQueryParameters3D.create(subject, view, 1 | 2)
			if not state.intersect_ray(ray).is_empty():
				continue
			game.eye.global_position = view
			game.eye.look_at(subject)
			for tick in 6:
				await RenderingServer.frame_post_draw
			var file = "street-%02d.png" % actor.id
			if root.get_texture().get_image().save_png(destination.path_join(file)) == OK:
				print("STREET ", file, " ", subject)
				saved += 1
			break
	print("STREET_PEOPLE ", saved)
	game.shutdown(0 if saved > 0 else 1)
