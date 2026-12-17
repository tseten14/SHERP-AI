extends Node3D
const Store = preload("res://world/store.gd")
const LENGTH = Store.LENGTH_M
const COUNT = Store.COUNT
var resident := {}
var pending := {}
var peak := 0
var loaded := {}
var failed := false

func update_window(z: float, velocity: float):
	var center = clampi(Store.grid_cell(0, z).y,0,COUNT-1)
	var ahead = clampi(center + (1 if velocity <= 0 else -1),0,COUNT-1)
	var wanted := {}
	for index in [center,center-1,center+1,ahead+(1 if velocity <= 0 else -1)]:
		if index >= 0 and index < COUNT:
			wanted[index] = true
	for index in resident.keys():
		if not wanted.has(index):
			resident[index].queue_free()
			resident.erase(index)
	for index in pending.keys():
		var path = Store.chunk_path(index)
		var state = ResourceLoader.load_threaded_get_status(path)
		if state == ResourceLoader.THREAD_LOAD_IN_PROGRESS:
			continue
		pending.erase(index)
		if state != ResourceLoader.THREAD_LOAD_LOADED:
			failed = true
			continue
		var packed = ResourceLoader.load_threaded_get(path)
		if wanted.has(index):
			var chunk = packed.instantiate()
			add_child(chunk)
			chunk.position.z = -index*LENGTH
			resident[index] = chunk
			loaded[index] = true
	for index in wanted:
		if resident.has(index) or pending.has(index) or pending.size() >= 4:
			continue
		var path = Store.chunk_path(index)
		if ResourceLoader.load_threaded_request(path,"PackedScene",false,ResourceLoader.CACHE_MODE_REUSE) == OK:
			pending[index] = true
		else:
			failed = true
	peak = maxi(peak,resident.size())
