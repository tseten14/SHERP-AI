extends SceneTree
const Store = preload("res://world/store.gd")

const CityPack = preload("res://ann_arbor/city_pack.gd")

func _initialize():
	call_deferred("validate")

func validate():
	var directory=Store.root_path().path_join("ann-arbor")
	var world=JSON.parse_string(FileAccess.get_file_as_string(directory.path_join("world.json")))
	if not world.has("cityPack") or not CityPack.mount(directory,world):
		push_error("Expected a complete local resource pack")
		quit(1)
		return
	var vegetation=JSON.parse_string(FileAccess.get_file_as_string(directory.path_join("trees.json")))
	var instances=0
	var curb_cells=0
	for key in world.chunks:
		var near_scene=load(CityPack.asset(directory,world,key+".scn"))
		var far_scene=load(CityPack.asset(directory,world,key+"-far.scn"))
		if near_scene==null or far_scene==null:
			quit(1)
			return
		var close=near_scene.instantiate()
		var far=far_scene.instantiate()
		var colliders=close.find_children("*","CollisionShape3D",true,false)
		if colliders.is_empty() or not far.find_children("*","CollisionShape3D",true,false).is_empty():
			push_error("Invalid collision ownership: "+key)
			quit(1)
			return
		for collider in colliders:
			if collider.get_parent().get_parent().name in ["paint", "crosswalk", "lane_dash", "approach"]:
				push_error("Road paint has a physical collision surface in cell " + key)
				quit(1)
				return
			if collider.shape==null:
				quit(1)
				return
		for curb in close.find_children("curb", "MeshInstance3D", true, false):
			if curb.find_children("*", "CollisionShape3D", true, false).is_empty():
				push_error("Visible curb is missing its physical edge in cell " + key)
				quit(1)
				return
			curb_cells += 1
		var tree_axes=far.find_children("TreeCanopy*","MultiMeshInstance3D",true,false)
		var count=vegetation.get(key,[]).size()
		var cards=0
		for batch in tree_axes: cards+=batch.multimesh.instance_count
		if cards!=count*2:
			push_error("Missing instanced foliage: "+key)
			quit(1)
			return
		if count > 0:
			for lod in ["tree","tree_mid"]:
				var total=0
				for group in close.find_children(lod+"0_*","MultiMeshInstance3D",true,false):
					var mesh=group.multimesh.mesh
					if mesh.resource_path!=CityPack.PREFIX+"street-art/"+lod+"-0.res" or mesh.get_surface_count()<3 or mesh.get_aabb().size.z<2.:
						push_error("Invalid shared tree geometry: "+key)
						quit(1)
						return
					total+=group.multimesh.instance_count
				if total!=count:
					push_error("Incorrect "+lod+" placement count in "+key)
					quit(1)
					return
			instances+=count
		close.free()
		far.free()
	if curb_cells == 0:
		push_error("No mapped curbs found in the city")
		quit(1)
		return
	print("GEOGRAPHIC_PACK_PASS ",world.chunks.size()," near/far pairs, ",instances," tree instances, ",curb_cells," curb meshes")
	quit()
