extends Control
var roads
var car
var expanded = false


func _draw():
	if not roads or not car:
		return
	var extent = 185 if expanded else 77
	var mid = Vector2(extent, extent)
	var scale_factor = .8 if expanded else 1.
	draw_rect(Rect2(Vector2.ZERO, mid * 2), Color(.04, .065, .08, .88))
	for i in roads.nearby(car.position):
		var l = roads.lanes[i]
		var p = mid + Vector2(l.a.x - car.position.x, l.a.z - car.position.z) * scale_factor
		var q = mid + Vector2(l.b.x - car.position.x, l.b.z - car.position.z) * scale_factor
		draw_line(p, q, Color("#607174"), 2, true)
	for actor in roads.fleets:
		if actor.active:
			var offset = actor.node.position - car.position
			draw_circle(mid + Vector2(offset.x, offset.z) * scale_factor, 2., Color("#b2c6bc"))
	var nose = Vector2(car.basis.z.x, car.basis.z.z).normalized()
	draw_colored_polygon(
		PackedVector2Array(
			[
				mid + nose * 7.,
				mid - nose * 5. + nose.orthogonal() * 4.,
				mid - nose * 5. - nose.orthogonal() * 4.
			]
		),
		Color("#ffbd72")
	)
