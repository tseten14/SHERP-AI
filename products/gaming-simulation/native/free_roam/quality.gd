extends RefCounted

# Keep the renderer's effects, geometry, lighting and UI at the selected quality.
# Adapt only the number of 3D pixels when measured GPU time exceeds the budget.
const FPS = 60
const BUDGET_MS = 1000.0 / FPS
const SCALES = [.65, .72, .80, .88, .94, 1., 1.1, 1.2]
const SAMPLE_COUNT = 30
const SETTLE_FRAMES = 15
var level = SCALES.size() - 1
var samples = PackedFloat32Array()
var settling = SETTLE_FRAMES
var overloaded = 0
var headroom = 0


func settle():
	samples.clear()
	settling = SETTLE_FRAMES
	overloaded = 0
	headroom = 0


func sample(gpu_ms: float) -> bool:
	if not is_finite(gpu_ms) or gpu_ms <= 0.:
		return false
	if settling > 0:
		settling -= 1
		return false
	samples.append(gpu_ms)
	if samples.size() < SAMPLE_COUNT:
		return false
	samples.sort()
	var median = samples[SAMPLE_COUNT / 2]
	var p95 = samples[floori(SAMPLE_COUNT * .95)]
	samples.clear()
	overloaded = overloaded + 1 if p95 > BUDGET_MS else 0
	var next = mini(level + 1, SCALES.size() - 1)
	# Predict the extra pixel cost of going up, leaving headroom for busier streets.
	var projected = p95 * pow(SCALES[next] / SCALES[level], 2.)
	headroom = headroom + 1 if projected < BUDGET_MS * .90 else 0
	if level > 0 and (overloaded >= 2 or median > BUDGET_MS * 1.25):
		level -= 1
		# A severely over-budget median can skip one step on a large Retina viewport.
		if level > 0 and median > BUDGET_MS * 1.5:
			level -= 1
	elif next != level and headroom >= 6:
		level = next
	else:
		return false
	settle()
	return true


func scale():
	return SCALES[level]
