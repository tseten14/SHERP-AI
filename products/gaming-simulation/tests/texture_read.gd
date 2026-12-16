extends SceneTree

# Resource decode and storage timings only. The headless driver never uploads
# the payload to Metal. Do not infer cold SSD throughput from either pass.
const Store = preload("res://world/store.gd")
const City = preload("res://ann_arbor/city_pack.gd")


func _initialize():
	call_deferred("run")


func run():
	var directory = Store.root_path().path_join("ann-arbor")
	var world = JSON.parse_string(FileAccess.get_file_as_string(directory.path_join("world.json")))
	if not world or not City.mount(directory, world):
		quit(1)
		return
	var folder = City.PREFIX.path_join("textures")
	var keys = DirAccess.get_files_at(folder)
	if keys.is_empty():
		push_error("No packed textures")
		quit(1)
		return
	for pass_index in 2:
		var durations = []
		var payload_bytes = 0
		var storage_bytes = 0
		var total_us = 0
		for key in keys:
			var path = folder.path_join(key)
			var start = Time.get_ticks_usec()
			var texture = ResourceLoader.load(
				path, "ImageTexture", ResourceLoader.CACHE_MODE_IGNORE
			)
			var elapsed = Time.get_ticks_usec() - start
			if not texture or not texture.get_image() or texture.get_image().is_empty():
				push_error("Unreadable texture " + key)
				quit(1)
				return
			durations.append(elapsed)
			total_us += elapsed
			payload_bytes += texture.get_image().get_data_size()
			storage_bytes += FileAccess.open(path, FileAccess.READ).get_length()
		durations.sort()
		print(
			"TEXTURE_READ ",
			JSON.stringify(
				{
					"pass": pass_index + 1,
					"count": keys.size(),
					"total_us": total_us,
					"p50_us": durations[floori(keys.size() * .5)],
					"p95_us": durations[floori(keys.size() * .95)],
					"payload_bytes": payload_bytes,
					"storage_bytes": storage_bytes
				}
			)
		)
	quit()
