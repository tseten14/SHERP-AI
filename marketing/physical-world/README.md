# SHERP-AI · Intelligence for the physical world

[Watch the two-minute film](exports/SHERP-AI-Web.mp4?raw=true) · [30-second cut](exports/SHERP-AI-30s.mp4?raw=true) · [15-second vertical teaser](exports/SHERP-AI-15s.mp4?raw=true)

[![A tracking shot from the Ann Arbor driving simulation](exports/Thumbnail.jpg)](exports/SHERP-AI-Web.mp4?raw=true)

**One trip through Ann Arbor connects the film.** The blue sedan follows the Munger to Hadley route. An orange car brakes ahead of it. After the stop, the camera moves into the driver’s seat, then above the cars and out over the street grid. Later the same orange car appears as a tracked object.

[Poster](exports/Poster.jpg) · [Storyboard](storyboard.jpg) · [38 shot prompts and transitions](project/shots.tsv) · [Narration](NARRATION.md) · [Asset inventory and tests](PRODUCTION.md) · [Rebuild the edit](RENDER.md) · [Technical checks and SHA-256 hashes](checks.json)

## Delivery

| Edition | Picture | English captions | Integrated loudness |
| --- | --- | --- | --- |
| Local master · 2:00 | 1920 × 1080 · 2,880 frames · CRF 14 | [SRT](exports/SHERP-AI.srt) | −15.9 LUFS |
| Web · 2:00 | 1920 × 1080 · 2,880 frames · 5.5 Mbps target | [SRT](exports/SHERP-AI.srt) | −15.9 LUFS |
| Campaign · 0:30 | 1920 × 1080 · 720 frames | [SRT](exports/SHERP-AI-30s.srt) | −17.4 LUFS |
| Social · 0:15 | 1080 × 1920 · 360 frames | [SRT](exports/SHERP-AI-15s.srt) | −17.4 LUFS |

The homepage edit follows a blue route line from the globe to Ann Arbor and back to the street network. The narrator asks what that line leaves out. A pair of moving markers shows the distance between the cars shrink from 30 to 9 meters. The two-minute edit has a new [voice performance](project/home_voice.py), score arrangement and [WebVTT captions](exports/SHERP-AI.vtt). The two shorter campaigns retain their original narration and mix.

All four MP4s have 24 fps H.264 video, Rec. 709 color, stereo AAC at 48 kHz and selectable English subtitles. The long edits have eleven chapter markers. The landscape timeline was rendered at native 1080p. The analytical layers use their own source resolutions. The portrait cut enlarges a moving 608 × 1080 crop and sets type separately at the delivery size. There is no 4K upscale.

The 408 MiB master, original captures, voice takes, audio stems and model weights stay outside Git. Keep the original capture cache for a full rebuild.

## The seven acts

| Time | Action |
| --- | --- |
| 0:00–0:10 | The camera approaches Michigan through a procedural cloud layer and finds the route on aerial imagery. |
| 0:10–0:22 | Explore tilts from the campus map into 3D and hands the trip to the simulator. |
| 0:22–1:09 | The sedan turns, follows, brakes and stops. Driver, depth, perception, overhead and network views change the scale of the same trip. |
| 1:09–1:26 | Rooftop proposals appear on aerial imagery. GeoVideo tracks the lead car on a simulated dashcam recording. |
| 1:26–1:39 | Michigan emissions estimates give way to relative heat predictions over the earlier crop. |
| 1:39–1:52 | A simulated property walk leads into a bridge inventory cleanup and a map of the resulting points. |
| 1:52–2:00 | Seven moving strips converge on the street grid and the SHERP-AI mark. |

The driving sequence shows a scripted simulation. The street animation illustrates network flow. No live traffic forecast or autonomous road test is claimed. GeoVideo appears as a preview. See [production notes](PRODUCTION.md) for the extent of testing and model coverage.
