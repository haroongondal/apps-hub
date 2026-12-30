# Clean up Phase 0 datasets

## Look-alikes

Task 3, `lookalike_tune.py` (run with `-I`; `extract` needs `av`, `tune` needs only numpy, onnxruntime and Pillow).
Downloads live in the git-ignored `.superpowers/sdd/2026-11-18-image-tools-2.0/dl/<name>/`; no images or models are committed.

Source: three Blender open movies, cut into shots, frames stored as JPEG. Licence read on each project's own page.

| Film | File (bytes) | Licence, where read |
| --- | --- | --- |
| Tears of Steel | https://download.blender.org/demo/movies/ToS/tears_of_steel_720p.mov (372,178,639) | CC BY 3.0, https://mango.blender.org/sharing/ |
| Big Buck Bunny | https://download.blender.org/peach/bigbuckbunny_movies/BigBuckBunny_640x360.m4v.zip (121,284,117) | CC BY 3.0, https://peach.blender.org/about/ |
| Elephants Dream | https://download.blender.org/ED/elephantsdream-720-h264-st-aac.mov (152,496,338) | CC BY 2.5, https://orange.blender.org/license/ |

Used: 212 series (shots of 2.6 s or more, not near-black: 82 + 64 + 66), 6 frames each, 1,272 photos. Per series: a burst of 4 frames
0.15 s apart plus 2 re-takes at +1.2 s and +2.0 s. Shots come from a cut detector (mean grey difference over 25 on a 64x36 frame),
so a few "series" are one real shot split in two and a few distinct shots of one scene are labelled apart; both lower the measured precision.

Skipped: Automatic Triage for a Photo Series (phototriage.cs.princeton.edu does not answer from here, so no licence could be read; a research
dataset); Google HDR+ bursts (CC BY-SA 4.0 but raw DNG frames in hundreds of GB); Wikimedia Commons series (commons.wikimedia.org resets the
connection from this machine, so no capture times or per-file licences could be read); Sintel (680 MB for the same kind of data).

Vectors are made as the phone index makes them (256 px fit, `tools/photo-bench/ref.py` prep, ONNX Runtime 1 thread, int8 quantize like
`PhotoIndex.kt`), model `Xenova/clip-vit-base-patch32` @ 6b7c523, sha256 verified. Hard negatives: other shots of the same film at most 10 min
apart (268,664 pairs); easy negatives: other films (535,824); positives 3,180 pairs (1,272 burst pairs). Rule: highest recall with precision
against hard negatives >= 0.95.

| Cosine | recall (all) | recall (burst) | precision, hard | precision, hard at 10:1 | precision, easy |
| --- | --- | --- | --- | --- | --- |
| 0.90 | 0.763 | 0.908 | 0.504 | 0.896 | 0.988 |
| 0.92 | 0.647 | 0.837 | 0.663 | 0.943 | 0.993 |
| 0.93 | 0.571 | 0.775 | 0.736 | 0.959 | 0.994 |
| 0.95 | 0.383 | 0.585 | 0.854 | 0.980 | 0.996 |
| 0.96 | 0.276 | 0.450 | 0.915 | 0.989 | 0.997 |
| 0.97 | 0.164 | 0.278 | 0.981 | 0.998 | 0.998 |
| 0.98 | 0.062 | 0.108 | 0.995 | 0.999 | 1.000 |

(int8 vectors; "hard at 10:1" weights the hard negatives down to ten hard pairs per positive pair, as a sparser gallery would have.)
Chosen by the rule: **0.97** (precision 0.981, recall 0.164; burst recall 0.278). With the 10:1 weighting the rule gives 0.93 (precision 0.959,
recall 0.571). Float vectors give the same choices (0.97 raw with precision 0.957, 0.93 weighted); int8 cosines read about 0.005 lower
at the same pair, so quantisation does not move the threshold. Caveat: CGI and film footage, not phone photos; run `lookalike_tune.py tune` for the full table.

## Blur

Task 2, `blur_tune.py` (run with `-I`; needs only numpy and Pillow; usage in its docstring). Scores are cached in the git-ignored
`.superpowers/sdd/2026-11-18-image-tools-2.0/blur-cache.json`; no images are committed.

Source: the CERTH image blur dataset (Mavridaki and Mezaris, ICIP 2014), https://mklab.iti.gr/results/certh-image-blur-dataset/ (page dated
2013-11-01; the file is https://mklab.iti.gr/files/imageblur/CERTH_ImageBlurDataset.zip, about 2 GB, 2,450 images in all).

Licence: not an open licence. The page's copyright notice, read on that page on 2026-11-18, says: "The images distributed as part of the CERTH
image blur dataset were captured by members of the ITI team. The copyright of each image remains with the corresponding photographer. They are
provided to the scientific community as part of the CERTH image blur dataset for use in scientific benchmarking and evaluation of research
works." Asked to cite Mavridaki and Mezaris, "No-Reference blur assessment in natural images using Fourier transform and spatial pyramids",
ICIP 2014. Scoring a threshold against it is benchmarking and evaluation, so this use is allowed; the images are used locally only and never
committed or redistributed.

Used: the evaluation set only, 1,480 photos (3 to 10 megapixels, JPEG, mostly 3872x2592 and 3648x2736): the natural blur set (411 blurred,
589 sharp; the labels count matches the page) and the digital blur set (450 blurred, 30 sharp; the 30 sharp are the originals of the 450, blurred
with Gaussian, motion and disk filters). Labels come from NaturalBlurSet.xlsx and DigitalBlurSet.xlsx in the zip (1 = blurred, -1 = sharp; the
natural sheet lists names without ".jpg"). Fetched by reading the zip's central directory, then HTTP range requests for the EvaluationSet
entries only, each CRC-32 checked, into `.superpowers/sdd/2026-11-18-image-tools-2.0/dl/certh-blur/eval/`; the training set was not downloaded.

Score: variance of the Laplacian on the 512 px grey thumbnail (`ref.py`), flagged when below the threshold. Two thumbnails because the phone's
`ContentResolver.loadThumbnail` filter is not Pillow: (a) full decode, `thumb512` with LANCZOS; (b) JPEG-like, `draft` scale then BILINEAR.
Rule (R7): the threshold with the most blurred flagged while at most 10% of the sharp are flagged.

| Set, filter | default threshold | blurred flagged | sharp flagged | AC-4 (85% / 10%) | threshold for 85% blurred, sharp flagged there |
| --- | --- | --- | --- | --- | --- |
| natural, a | 282.5 | 66.9% | 9.8% | MISS | 592.4, 33.8% |
| natural, b | 132.1 | 62.8% | 9.8% | MISS | 298.8, 36.0% |
| digital, a | 365.3 | 97.3% | 10.0% | PASS | 182.7, 3.3% |
| digital, b | 182.0 | 96.9% | 10.0% | PASS | 96.1, 3.3% |
| pooled, a | 284.1 | 81.5% | 9.9% | MISS | 346.5, 15.5% |
| pooled, b | 133.7 | 79.0% | 9.9% | MISS | 174.5, 17.0% |

Read it as: on real, naturally blurred photos the variance of the Laplacian alone does not reach AC-4. At 85% blurred caught it flags a third of the
sharp photos (natural); at 10% sharp flagged it catches about two in three blurred. The digital set passes easily but has only 30 sharp photos
(so 10% is three photos) and its blur is uniform and strong, so it is weak evidence; the natural set is the one that matters. The slider has
to carry the trade: the pooled curve (filter a) runs 46.9% blurred / 0.6% sharp at t = 79, 64.3 / 3.1 at 139, 78.2 / 8.1 at 244, 89.7 / 20.2 at 427
(full curves of 14 thresholds per set and filter: `python -I blur_tune.py <eval dir>`).

Filter sensitivity: the default moves a lot. Scores from the draft plus BILINEAR thumbnail are about half those of the LANCZOS one (default b / a
= 0.47 natural, 0.50 digital), because a bilinear downscale is smoother. Applying the filter-a threshold to filter-b scores flags 34% of the
sharp photos (natural) instead of 10%. So the threshold has to be set against the same thumbnail the phone makes (or rescaled by about 0.47);
a number tuned here on Pillow LANCZOS would over-flag on a bilinear thumbnail.

Low-texture sharp photos (Review Focus 3, grey spread below 0.08): of the 58 natural sharp photos flagged at the default, 1 (filter a;
`Original_84`, spread 0.035) or 2 (filter b; `Original_84`, `Original_85`) are low-texture. Flat images are not the main cause of the false flags; the rest
are ordinary sharp photos with low Laplacian variance (shallow depth of field, smooth subjects), which this score cannot tell from blur.

## Edge fineness

`edge_tune.py` (run with `-I` on the CERTH evaluation photos, all 1,480). Why: on the phone the threshold above offered a portrait on black, a flat drawing, a
clock with thin digits and nearly black photos as blurry. The variance of the Laplacian falls with contrast and with every plain area, not only with blur.
`ref.edge_fineness` divides the Laplacian energy by the gradient energy, so contrast and plain areas cancel out. A photo is offered only below the slider's
threshold AND below a fixed fineness.

Every picture goes through the phone's own steps (the script's docstring): a JPEG thumbnail sampled by a whole number to at least 540 px, then the bilinear
shrink to 512 px. That shrink softens every edge, so the fineness is taken before it. How Android samples (averaging, or picking single pixels) and the 540 px
are read from its known behaviour, not measured on the phone; both ways were run. A picture under 1024 px is loaded as it is, so a piece cut out of a photo at its
own size shows the camera's softness: the "cut" columns are five squares out of each sharp photo, by side in px.

Rules, each together with the slider's threshold: **0** no fineness; **1** fineness of the shrunk picture below 1.5; **2** of the loaded picture below 1.2; **3a** of
the loaded and the shrunk picture below 1.2; **3b** of the loaded picture and of half of it (`edge_fineness`) below 1.2; **3** the same below 1.0 (chosen).
Offered at the default slider (132.1); wrong entries are the worst case over both ways of sampling and every size, blurred photos found are the range:

| | 0 | 1 | 2 | 3a | 3b | **3** |
| --- | --- | --- | --- | --- | --- | --- |
| sharp photos | 8.9% | 0.8% | 0.2% | 0.2% | 0.0% | 0.0% |
| cut 500 | 56.6% | 19.6% | 13.0% | 13.0% | 3.2% | 1.3% |
| cut 560 | 67.2% | 26.3% | 12.1% | 12.1% | 2.5% | 0.9% |
| cut 640 | 55.7% | 17.6% | 10.3% | 9.8% | 2.2% | 0.7% |
| cut 720 | 46.0% | 13.1% | 11.0% | 7.9% | 2.3% | 0.9% |
| cut 800 | 37.4% | 8.9% | 8.9% | 4.3% | 1.8% | 0.6% |
| cut 960 | 25.0% | 3.9% | 6.0% | 1.7% | 1.7% | 0.5% |
| cut 1020 | 20.9% | 2.7% | 5.9% | 1.2% | 1.7% | 0.8% |
| cut 1100 | 39.5% | 17.2% | 4.6% | 4.6% | 0.4% | 0.1% |
| cut 1300 | 25.0% | 7.2% | 3.6% | 3.4% | 0.2% | 0.1% |
| subject on black | 41.4% | 0% | 0% | 0% | 0% | 0% |
| darkened photos | 100% | 0% | 0% | 0% | 0% | 0% |
| drawn mugs | 100% | 16.2% | 0% | 0% | 0% | 0% |
| drawn boxes | 100% | 46.2% | 0% | 0% | 0% | 0% |
| boxes, every edge half way | 100% | 100% | 0% | 0% | 0% | 0% |
| natural blurred found | 46-62% | 21-43% | 12-25% | 12-24% | 8-15% | 4-12% |
| digital blurred found | 73-89% | 56-73% | 53-59% | 47-58% | 36-47% | 32-39% |

Why half the size and not the shrunk picture as the second reading: from 560 or 640 px the shrink changes the scale so little that both readings are the same.
Why 1.0: a wrong entry can cost a photo and a missed one costs nothing. The lowest drawing measures 1.78. The price is that only clear blur is found, and that
the slider's upper half adds nothing: natural blurred found is 4-9% at 26.0 and 4-12% at both 132.1 and 298.8, digital 25-30%, 32-39% and 32-40%.

Judging only the sharpest tile (3x3 to 6x6 grids) instead was tried on the 512 px pictures: it finds hardly more blurred ones, and every dark photo stays in.
No set of photographed old prints is at hand, and a soft print has soft edges like a blurred photo, so this does not replace the print check
(`ReelPrompts.isPrint`), whose cut is not measured: the text half of the photo search model was not on the Mac.
