extends SceneTree

const Preferences = preload("res://free_roam/preferences.gd")
var failures = []
var checks = 0


func check(ok, name):
	checks += 1
	if not ok:
		failures.append(name)


func _initialize():
	var saved = ConfigFile.new()
	saved.set_value("game", "graphics", 0)
	saved.set_value("game", "vehicle", 2)
	saved.set_value("keys", "accelerate", KEY_I)
	saved.set_value("audio", "Master", -18.)
	var prefs = Preferences.new()
	prefs.restore(saved)
	check(prefs.vehicle == 2 and prefs.graphics == 0, "legacy values")
	check(prefs.controls.accelerate == KEY_I and prefs.volume.Master == -18., "legacy controls")
	prefs.apply_launch(["--vehicle=sedan", "--graphics=auto"])
	check(prefs.vehicle == 0 and prefs.graphics == -1, "automatic preset override")
	prefs.apply_launch(["--vehicle=pickup", "--graphics=ultra"])
	check(prefs.vehicle == 2 and prefs.graphics == 3, "pickup and ultra override")
	prefs.apply_launch(["--vehicle=suv", "--graphics=medium"])
	check(prefs.vehicle == 1 and prefs.graphics == 1, "SUV and medium override")
	prefs.apply_launch(["--vehicle=../../scene", "--graphics=5"])
	check(prefs.vehicle == 1 and prefs.graphics == 1, "unknown launch options")
	saved.set_value("game", "weather", 9)
	saved.set_value("game", "graphics", 4)
	prefs.restore(saved)
	check(prefs.weather == 9 and prefs.graphics == 4, "twilight and cinematic persist")
	saved.set_value("game", "vehicle", "pickup")
	saved.set_value("game", "graphics", 7)
	saved.set_value("game", "weather", -1)
	saved.set_value("game", "camera", null)
	saved.set_value("game", "traffic", 1200)
	saved.set_value("audio", "Master", NAN)
	saved.set_value("audio", "Effects", 72)
	saved.set_value("audio", "Environment", -200)
	saved.set_value("keys", "brake", KEY_I)
	prefs = Preferences.new()
	prefs.restore(saved)
	check(prefs.vehicle == 0 and prefs.graphics == -1, "invalid numeric ranges")
	check(prefs.weather == 0 and prefs.camera == 0 and prefs.traffic == 8, "invalid gameplay state")
	check(
		(
			prefs.volume.Master == 0.
			and prefs.volume.Environment == -30.
			and prefs.volume.Effects == 0.
		),
		"safe audio limits"
	)
	check(prefs.controls == Preferences.DEFAULT_KEYS, "duplicate bindings")
	check(not prefs.valid_key(KEY_F11) and not prefs.valid_key(KEY_C), "menu shortcuts reserved")
	check(not prefs.valid_key(0) and not prefs.valid_key("W"), "malformed bindings")
	print("ROAM_PREFERENCES ", checks, " checks, failures=", failures)
	quit(0 if failures.is_empty() else 1)
