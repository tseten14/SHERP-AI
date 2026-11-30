# Street actor models

Tevy publishes these synthetic vehicle and human models under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Model selection, paint, stature and animation belong to the simulation. An agency-reported bus position uses the same generic city bus asset. [Publisher catalog](https://tevy.dev/models.json)

| Scene class | Source model |
| --- | --- |
| sedan | [Family Sedan](https://tevy.dev/models/family-sedan) |
| suv | [Mid-Size SUV](https://tevy.dev/models/suv) |
| pickup | [Crew-Cab Pickup](https://tevy.dev/models/pickup-truck) |
| hatchback | [Five-Door Hatchback](https://tevy.dev/models/hatchback) |
| sports | [Muscle Car](https://tevy.dev/models/muscle-car) |
| electric | [Electric Grand Tourer](https://tevy.dev/models/electric-gt) |
| van | [High-Roof Delivery Van](https://tevy.dev/models/delivery-van) |
| truck | [Tow Truck](https://tevy.dev/models/tow-truck) |
| semi | [Semi Truck and Trailer](https://tevy.dev/models/semi-truck) |
| bus | [Low-Floor City Bus](https://tevy.dev/models/city-bus) |
| motorcycle | [Cruiser Motorcycle](https://tevy.dev/models/cruiser-motorcycle) |
| taxi | [City Taxi](https://tevy.dev/models/city-taxi) |
| service | [Garbage Truck](https://tevy.dev/models/garbage-truck) |
| pedestrian | [Casual Walker](https://tevy.dev/models/casual-walker) |
| hiker | [Hiker](https://tevy.dev/models/hiker) |
| walker | [Dog Walker](https://tevy.dev/models/dog-walker) |

The file `sources.json` pins each original GLB and its verified SHA-256. The asset bake decodes compressed textures and mesh buffers offline, merges static vehicle pieces, preserves articulated wheel pivots, and packs material colours and surface roughness/metalness into small palettes. The three character rigs retain their walk and idle clips. Distant vehicle meshes derive from the same models by simplifying their triangles and sampling their surface colours.

The application loads only local glTF, binary geometry and image files. The offline tools can be installed outside the application workspace.

```sh
npm install --prefix /tmp/sherpai-model-tools @gltf-transform/core@4.5.1 @gltf-transform/extensions@4.5.1 @gltf-transform/functions@4.5.1 meshoptimizer@1.3.0 sharp@0.35.6
MOBILITY_BAKE_TOOLS=/tmp/sherpai-model-tools node apps/web/scripts/bake-mobility.mjs
```
