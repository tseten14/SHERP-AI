extends RefCounted

# Explicit numbers-only run at the actual player viewport. No forced draws,
# captures, preference access or changes to the uncapped rendering audit.
const DURATION_SECONDS = 30.
const WARMUP_SECONDS = 3.
var last_tick = 0
var intervals = PackedFloat32Array()
var gpu = PackedFloat32Array()
var steps = []
var previous_scale = 0.
var min_scale = INF
var resident_peak = 0
var worst_ms = 0.
var worst_time = 0.
var worst_scale = 0.


func record(game, gpu_ms, scale):
	var now = Time.get_ticks_usec()
	if not is_equal_approx(previous_scale, scale):
		previous_scale = scale
		steps.append([snappedf(game.qa_clock, .01), snappedf(scale, .01)])
	min_scale = minf(scale, min_scale)
	resident_peak = maxi(resident_peak, game.resident.size())
	if game.qa_clock > WARMUP_SECONDS and last_tick != 0:
		var elapsed = (now - last_tick) / 1000.
		intervals.append(elapsed)
		if elapsed > worst_ms:
			worst_ms = elapsed
			worst_time = game.qa_clock
			worst_scale = scale
		if is_finite(gpu_ms) and gpu_ms > 0.:
			gpu.append(gpu_ms)
	last_tick = now
	if game.qa_clock >= DURATION_SECONDS:
		finish(game)


func percentile(series, p):
	if series.is_empty():
		return null
	return snappedf(series[mini(series.size() - 1, floori(series.size() * p))], .001)


func finish(game):
	var total = 0.
	var over_20 = 0
	var over_33 = 0
	var over_50 = 0
	for ms in intervals:
		total += ms
		over_20 += int(ms > 20.)
		over_33 += int(ms > 1000. / 30.)
		over_50 += int(ms > 50.)
	intervals.sort()
	gpu.sort()
	var report = {
		"renderer": RenderingServer.get_current_rendering_driver_name(),
		"device": RenderingServer.get_video_adapter_name(),
		"viewport": str(game.get_viewport().get_texture().get_size()),
		"preset": game.PRESETS[game.preset],
		"adaptive": game.adaptive != null,
		"fps_cap": Engine.max_fps,
		"warmup_seconds": WARMUP_SECONDS,
		"samples": intervals.size(),
		"gpu_samples": gpu.size(),
		"average_fps": snappedf(1000. * intervals.size() / total, .01) if total > 0 else null,
		"frame_p50_ms": percentile(intervals, .50),
		"frame_p95_ms": percentile(intervals, .95),
		"frame_p99_ms": percentile(intervals, .99),
		"over_20_ms": over_20,
		"over_33_ms": over_33,
		"over_50_ms": over_50,
		"longest_ms": worst_ms,
		"longest_at_seconds": snappedf(worst_time, .001),
		"longest_scale": snappedf(worst_scale, .01),
		"gpu_max_ms": percentile(gpu, 1.),
		"gpu_p50_ms": percentile(gpu, .50),
		"gpu_p95_ms": percentile(gpu, .95),
		"metres": snappedf(game.km, .01),
		"resident_peak": resident_peak,
		"min_scale": snappedf(min_scale, .01),
		"scale_steps": steps
	}
	print("QUALITY_BENCHMARK ", JSON.stringify(report))
	game.shutdown(0 if gpu.size() >= 30 and total > 0 else 1)
