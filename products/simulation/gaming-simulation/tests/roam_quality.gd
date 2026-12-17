extends SceneTree

const Quality = preload("res://free_roam/quality.gd")
const Preferences = preload("res://free_roam/preferences.gd")
var checks = 0
var failures = []


func _initialize():
	call_deferred("run")


func check(ok, name):
	checks += 1
	if not ok:
		failures.append(name)


func feed(control, gpu_ms, count):
	for i in count:
		control.sample(gpu_ms)


func run():
	check(Preferences.automatic_graphics("Apple M1", "metal", true) == 4, "Apple Metal player")
	check(Preferences.automatic_graphics("Apple M5 Pro", "metal", true) == 4, "Apple Pro player")
	check(Preferences.automatic_graphics("Apple M5 Pro", "metal", false) == 2, "QA reference")
	check(Preferences.automatic_graphics("Apple M1", "vulkan", true) == 2, "non-Metal driver")
	check(Preferences.automatic_graphics("", "dummy", true) == 1, "unknown adapter")
	var control = Quality.new()
	check(control.scale() == 1.2 and Quality.FPS == 60, "maximum initial scale and GPU budget")
	for ms in [0., NAN, INF, -10.]:
		feed(control, ms, 120)
	check(
		control.samples.is_empty() and control.settling == Quality.SETTLE_FRAMES,
		"invalid or unavailable GPU measurements"
	)
	feed(control, 85., Quality.SETTLE_FRAMES)
	for i in 3:
		feed(control, 11., 29)
		control.sample(66.)
	check(control.scale() == 1.2, "warmup and an isolated hitch do not reduce quality")
	feed(control, 18., 30)
	check(control.scale() == 1.2, "one over-budget window")
	feed(control, 18., 30)
	check(control.scale() == 1.1, "two sustained slow windows")
	feed(control, 14., Quality.SETTLE_FRAMES + 180)
	check(control.scale() == 1.1, "no recovery without projected headroom")
	feed(control, 10., 179)
	check(control.scale() == 1.1, "wait for six clear windows")
	control.sample(10.)
	check(control.scale() == 1.2, "recover one step at a time")
	feed(control, 32., Quality.SETTLE_FRAMES + 30)
	check(control.scale() == 1., "severe sustained overload")
	feed(control, 32., 400)
	check(control.scale() == Quality.SCALES[0], "respect resolution floor")
	feed(control, 6., 1400)
	check(control.scale() == 1.2, "recover maximum quality")
	control.settle()
	feed(control, 18., Quality.SETTLE_FRAMES + 59)
	control.settle()
	feed(control, 18., Quality.SETTLE_FRAMES + 30)
	check(control.scale() == 1.2, "resize or pause invalidates old evidence")
	var original_fps = Engine.max_fps
	var game = load("res://free_roam/game.tscn").instantiate()
	root.add_child(game)
	check(game.render_cap() == 0 and Engine.physics_ticks_per_second == 60,
		"independent render rate with unchanged 60 Hz physics")
	check(game.PRESETS.slice(0, 3) == ["Performance", "Balanced", "Quality"],
		"launcher and native preset labels")
	# Exercise the QA selection without initializing the capture directory.
	game.roam_qa = true
	game.apply_preferences()
	check(
		game.preset == 2 and not game.adaptive and Engine.max_fps == original_fps,
		"unchanged uncapped QA reference"
	)
	game.roam_qa = false
	# The headless adapter has no GPU. Exercise player-only switching without saving.
	game.player_session = true
	game.preferences.graphics = -1
	game.set_graphics(4)
	check(
		game.adaptive != null and is_equal_approx(root.scaling_3d_scale, 1.2),
		"Cinematic automatic resolution"
	)
	for i in 5:
		game.preferences.graphics = i
		game.set_graphics(game.selected_graphics())
		check(game.preset == i and game.adaptive == null, "manual preset " + str(i))
		check(
			is_equal_approx(root.scaling_3d_scale, [.65, .82, 1., 1., 1.2][i]),
			"fixed manual scale " + str(i)
		)
	game.player_session = false
	game.build_menu()
	for expected in [-1, 0, 1, 2, 3, 4]:
		for btn in game.choices.get_children():
			if btn is Button and btn.text.begins_with("Graphics"):
				btn.pressed.emit()
				break
		check(game.preferences.graphics == expected, "menu cycle " + str(expected))
	print("ROAM_QUALITY ", checks, " checks, failures=", failures)
	game.shutdown(0 if failures.is_empty() else 1)
