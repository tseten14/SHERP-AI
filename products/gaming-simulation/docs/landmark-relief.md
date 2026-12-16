# Downtown landmark relief

The local [OpenStreetMap](https://www.openstreetmap.org/copyright) pilot supplies the footprints and storefront locations. The addresses below identify the mapped corners. Store names describe the map snapshot and may change. Public records and photographs informed the architectural motifs. All additions use original geometry and lettering, with no photographs embedded in the game.

| Address and location | OSM building way | Evidence and modeled detail |
| --- | --- | --- |
| 226 S Main, northwest corner of Liberty | 485972927 | [Current Magazine](https://www.ecurrent.com/food/a-sneak-peak-of-the-new-pretzel-bell/) identifies the restaurant. The [Ann Arbor Observer](https://annarborobserver.com/the-pretzel-bell-building/) describes the canopy and bell. A stepped rim wraps the two mapped corner bevels, with a flared brass bell over the entrance. |
| 223 S Main, northeast corner of Liberty | 488659508 | The [Fritz Building proposal](https://www.annarbor.com/business-review/downtowns-fritz-building-on-corner-of-liberty-and-main-to-get-new-look/) describes 8 ft and 16 ft display bays. The model uses those proposed widths. Their placement and projection are estimates. |
| 301 S Main, southeast corner of Liberty | 493526513 | The [Binder historical marker and photographs](https://www.hmdb.org/m.asp?m=155604) inform the cornice and projecting upper bays. |
| 300–302 S Main, southwest corner of Liberty | 493526521 | The [city’s 300-block elevation](https://www.a2gov.org/media/uroni4dk/2007-06-18_historicpresrecommendations.pdf#page=8) gives streetscape context. Corner masonry and cornice spacing are inferred. |
| 201 S Main, southeast corner of Washington | 467844847 | The [city plan](https://www.a2gov.org/media/wqvipujw/connectingwilliamplan__jan2013.pdf#page=35) identifies First National. The [owner’s street photograph](https://www.firstmartin.com/wp-content/uploads/2018/02/201-S-Main-3rd-Floor_032024.pdf#page=1) informs the arched entrance, stone trim and projecting clock. The hands are fixed. |
| 125 S Main, northeast corner of Washington | 467844854 | The [city planning agenda](https://a2gov.legistar.com/View.ashx?GUID=8C5EFCCE-075D-43D6-8F41-1B2B43F0DE2D&ID=1069354&M=A#page=2) identifies the site. The model retains the pilot building and adds inferred corner blocks and ledges. |
| 603 E Liberty, Michigan Theater | 154202627 | The [historic nomination excerpt](https://www.hmdb.org/m.asp?m=239321) and [restoration architect](https://www.hopkinsburns.com/michigan-theater) inform the south-facing arches, marquee and bulbs. |
| 233 S State, State Theatre | 154203600 | The [Observer](https://annarborobserver.com/guide/state-theatre/) identifies the Art Deco theater. The west-facing blade sign and canopy are stylized. |

## Placement and limits

Run `worldbuild/city_landmarks.py --pilot <pilot-ann-arbor-directory>` with the world Python and `SHERPAI_GAME_DATA` pointing to the full-city profile. The script checks both inventories, derives outward normals from oriented footprint edges and uses the pilot terrain and building-height rules. It writes `ann-arbor/city-build/landmarks.json` locally. At pack time `native/ann_arbor/city_landmarks.gd` groups the ornaments by cell and material after collision generation. The original street-level collision hulls remain in place. At First National this also retains collision above the visual wings, so the game is suitable for road travel and visual inspection, not roof access.

The eight parent footprints matched across both inventories. The additional component records for First National come from the full city. Across 51 pilot roof triangles, the largest difference between the rounded model roof and triangle-centroid height was under 4 mm. This measures consistency with the existing bake. Actual façade heights, colors, ornament spacing, sign profiles and historical changes remain approximate.


### First National roof correction

[Ann Arbor District Library’s historical guide](https://aadl.org/sites/default/files/docfiles/aa_observer_art_fair_guide_19790700.pdf#page=29) identifies the ten-story tower. The [building description](https://en.wikipedia.org/wiki/First_National_Bank_Building_(Ann_Arbor,_Michigan)) describes pale terra cotta and rear wings of two and five stories. The four local OpenStreetMap parts 1577277308 through 1577277311 have 10, 5, 5 and 2 levels. Together they differ from the parent footprint by 1.72 m² of symmetric difference over a footprint of about 728 m². The baker rejects a mismatch over 2 m². It removes the duplicate visual shell and obsolete roof strips, groups the windows in vertical piers and retains a single shared arcade. The near and distant scenes must each have three roof elevations. Floor heights, trim and clock details are inferred.
