extends SceneTree

# Only exercise ranking. Never attach the world to the tree, mount a pack or
# start the asynchronous loader. All cells have synthetic, empty metadata.
const World = preload("res://ann_arbor/world.gd")
var city = World.new()
var failures = []
var samples = 0


func check(ok: bool, message: String):
	if not ok and message not in failures:
		failures.append(message)


func rank(east: float, north: float, velocity: Vector3) -> Array:
	city.eye.position = Vector3(east, 20, -north)
	city.travel = velocity
	city.rank_window()
	samples += 1
	var keys = city.wanted.keys()
	var center = Vector2i(floori(east / 160.), floori(north / 160.))
	var center_key = "%d_%d" % [center.x, center.y]
	check(keys.size() <= 25, "window exceeds 25 cells")
	if city.manifest.chunks.has(center_key):
		check(keys.slice(0, 1) == [center_key], "center must come first")
		var forecast = "%d_%d" % [city.last_forecast.x, city.last_forecast.y]
		if city.last_forecast != center and city.manifest.chunks.has(forecast):
			check(keys.slice(1, 2) == [forecast], "forecast must precede ordinary neighbors")
	for key in keys:
		var base = key.trim_suffix("-far")
		check(city.manifest.chunks.has(base), "requested cell outside manifest")
		check(not (city.wanted.has(base) and city.wanted.has(base + "-far")), "duplicate LOD")
	for dx in range(-2, 3):
		for dy in range(-2, 3):
			var coord = center + Vector2i(dx, dy)
			var name = "%d_%d" % [coord.x, coord.y]
			if not city.manifest.chunks.has(name):
				continue
			var distant = maxi(absi(dx), absi(dy)) == 2 and coord != city.last_forecast
			check(city.wanted.has(name + ("-far" if distant else "")), "missing or wrong LOD")
	return keys


func _initialize():
	city.manifest = {"cell": 160, "chunks": {}}
	for x in range(-3, 4):
		for y in range(-3, 4):
			city.manifest.chunks["%d_%d" % [x, y]] = {}

	var parked = rank(80., 80., Vector3.ZERO)
	check(parked.size() == 25, "incomplete parked window")
	check(parked.slice(0, 2) == ["0_0", "0_1"], "parked view must favor north")
	check(parked.has("2_0-far"), "parked view promoted remote cell")
	var windows = city.stream_windows
	var demand = city.cell_demand
	for i in range(15):
		check(rank(80. + i, 80., Vector3.ZERO) == parked, "parked order changed")
	check(city.stream_windows == windows and city.cell_demand == demand, "idle churn")

	# Change speed and cross only a forecast boundary, then cross a cell.
	city.resident = {"0_0": null, "2_0-far": null}
	var slow = rank(100., 80., Vector3.RIGHT)
	check(slow.slice(0, 2) == ["0_0", "1_0"], "slow forward priority")
	check(city.retained_cells == 2, "retention must count matching LODs")
	var fast = rank(100., 80., Vector3.RIGHT * 20.)
	check(fast.slice(0, 2) == ["0_0", "2_0"], "fast forecast priority")
	check(city.retained_cells == 3, "far fallback counted as near")
	windows = city.stream_windows
	city.eye.rotation.y = PI
	check(rank(101., 81., Vector3.RIGHT * 20.) == fast, "orbit overrode travel")
	check(city.stream_windows == windows, "orbit caused streaming churn")
	var crossed = rank(161., 80., Vector3.RIGHT * 20.)
	check(crossed.slice(0, 2) == ["1_0", "2_0"], "crossing priority")
	check(crossed.has("-1_0-far"), "retiring edge was not demoted")

	city.eye.rotation.y = 0.
	var diagonal = rank(155., 155., Vector3(20, 0, -20))
	check(diagonal.slice(0, 2) == ["0_0", "2_2"], "diagonal forecast priority")
	var reverse = rank(80., 40., Vector3.BACK * 20.)
	check(reverse.slice(0, 2) == ["0_0", "0_-2"], "reverse must override forward gaze")
	var west = rank(40., 80., Vector3(-20, 0, -.001))
	windows = city.stream_windows
	check(rank(40., 80., Vector3(-20, 0, .001)) == west, "west wrap changed order")
	check(city.stream_windows == windows, "west wrap caused streaming churn")

	var negative = rank(-.1, -.1, Vector3.ZERO)
	check(negative.slice(0, 1) == ["-1_-1"], "negative cell must round down")
	var edge = rank(610., 80., Vector3.RIGHT * 20.)
	check(edge.size() == 15 and not edge.has("5_0"), "off-map forecast was requested")
	# Sweep all eight directions at corner crossings and maximum lead.
	# A sparse catalog may have a hole where the leading cell would be.
	city.manifest.chunks.erase("1_1")
	for east in [-321., -1., 159., 319.]:
		for north in [-161., 1., 159., 479.]:
			for sector in 8:
				var direction = Vector2.from_angle(sector * PI / 4.)
				rank(east, north, Vector3(direction.x, 0., -direction.y) * 100.)
	check(rank(2500., 2500., Vector3.ZERO).is_empty(), "stale cells beyond map")
	check(city.pending.is_empty() and city.queued_cells == 0, "ranking started asset I/O")
	city.eye.free()
	city.hud.free()
	city.credits.free()
	city.free()
	print("STREAM_PRIORITIES samples=", samples, " failures=", failures)
	quit(0 if failures.is_empty() else 1)
