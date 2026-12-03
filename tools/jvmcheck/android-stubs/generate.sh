#!/usr/bin/env bash
# usage: android-stubs/generate.sh
# Regenerates the Java stand-ins that stubify.py makes from the libraries' own sources (each set's other files,
# the Kotlin ones, are written by hand from the same sources; see README.md, "Stand-ins"). Fetches each source file
# from raw.githubusercontent.com into a fresh temporary folder, then runs stubify.py on it twice, so that classes
# generated later in the list resolve in the earlier ones. Prints what stubify left out (members that name a type
# with no stand-in): a call to one of them is a stand-in gap, reported by gate.sh as a `stand-in` error.
set -u
HERE=$(cd "$(dirname "$0")" && pwd); JC=$(dirname "$HERE")
ANDROID_ALL=${ANDROID_ALL:-${JVMCHECK_WORK:-/home/user/jvmcheck}/cache/gate/lib/android-all-16-robolectric-13921718-2.jar}
[ -f "$ANDROID_ALL" ] || { echo "generate: run gate.sh once first (it fetches $ANDROID_ALL)" >&2; exit 2; }
DL=$(mktemp -d); trap 'rm -rf "$DL"' EXIT
gen() { # gen <set> <label> <owner/repo/ref> <path[:Class.member|:Class+Supertype]>...
  local set_=$1 label=$2 repo=$3; shift 3
  for pass in 1 2; do for spec in "$@"; do
    local p=${spec%%:*} extra; extra=$(echo "$spec" | cut -s -d: -f2- | tr : ' ')
    local f="$DL/$(echo "$repo/$p" | tr / _)"
    [ -s "$f" ] || curl -sf -m 60 "https://raw.githubusercontent.com/$repo/$p" -o "$f" || { echo "generate: cannot fetch $repo/$p" >&2; exit 1; }
    # shellcheck disable=SC2086
    ANDROID_ALL=$ANDROID_ALL python3 -I "$JC/stubify.py" "$HERE" "$set_" "$label" "$f" $extra 2> "$DL/err" || { cat "$DL/err" >&2; exit 1; }
    [ $pass = 2 ] && sed 's/^stubify: //' "$DL/err"
  done; done
}
AX=androidx/androidx/androidx-main
C=core/core/src/main/java/androidx/core
gen core "androidx/androidx main" $AX $C/content/ContextCompat.java $C/app/ActivityCompat.java $C/app/ActivityOptionsCompat.java $C/app/Person.java $C/app/NotificationCompat.java $C/app/NotificationManagerCompat.java $C/app/NotificationChannelCompat.java $C/content/FileProvider.java $C/content/IntentCompat.java $C/content/pm/PackageInfoCompat.java $C/os/BundleCompat.java
gen lifecycle "androidx/androidx main" $AX lifecycle/lifecycle-livedata-core/src/main/java/androidx/lifecycle/LiveData.java
W=work/work-runtime/src/main/java/androidx/work
gen work "androidx/androidx main" $AX $W/ListenableWorker.java $W/WorkerParameters.java $W/ForegroundInfo.java $W/Operation.java $W/WorkContinuation.java
L=libraries; CM=$L/common/src/main/java/androidx/media3/common; TR=$L/transformer/src/main/java/androidx/media3/transformer; EF=$L/effect/src/main/java/androidx/media3/effect
gen media3 "androidx/media 1.11.1" androidx/media/1.11.1 $CM/C.java $CM/MimeTypes.java $CM/Effect.java $CM/MediaItem.java:MediaItem.Subtitle $CM/PlaybackException.java $CM/Player.java $CM/BasePlayer.java $CM/SimpleBasePlayer.java $CM/audio/AudioProcessor.java $CM/audio/BaseAudioProcessor.java $CM/VideoFrameProcessor.java $CM/VideoFrameProcessingException.java $CM/util/Size.java $CM/OverlaySettings.java $EF/GlEffect.java $EF/GlMatrixTransformation.java $EF/MatrixTransformation.java $EF/Presentation.java $EF/RgbMatrix.java $EF/FrameDropEffect.java $EF/TextureOverlay.java $EF/BitmapOverlay.java $EF/StaticOverlaySettings.java $EF/OverlayEffect.java $TR/Composition.java $TR/EditedMediaItem.java $TR/EditedMediaItemSequence.java $TR/Effects.java $TR/ExportResult.java $TR/ExportException.java $TR/ProgressHolder.java $TR/Codec.java $TR/DefaultEncoderFactory.java $TR/VideoEncoderSettings.java $TR/AudioEncoderSettings.java $TR/Transformer.java $TR/CompositionPlayer.java
CC=camera/camera-core/src/main/java/androidx/camera/core
gen camera "androidx/androidx main" $AX $CC/ExtendableBuilder.java $CC/UseCase.java "$CC/Preview.java:Builder+ExtendableBuilder<Preview>" $CC/ImageCapture.java $CC/ImageAnalysis.java $CC/ImageProxy.java $CC/ImageInfo.java $CC/Camera.java $CC/CameraControl.java $CC/CameraInfo.java $CC/CameraSelector.java $CC/FocusMeteringAction.java $CC/FocusMeteringResult.java $CC/MeteringPoint.java $CC/MeteringPointFactory.java $CC/SurfaceOrientedMeteringPointFactory.java $CC/ImageCaptureException.java $CC/resolutionselector/ResolutionSelector.java $CC/resolutionselector/ResolutionStrategy.java $CC/resolutionselector/AspectRatioStrategy.java $CC/UseCaseGroup.java $CC/SurfaceRequest.java $CC/ResolutionInfo.java camera/camera-view/src/main/java/androidx/camera/view/PreviewView.java
B=biometric/biometric/src/main/java/androidx/biometric
gen biometric "androidx/androidx main" $AX $B/BiometricConstants.java $B/BiometricPrompt.java $B/BiometricManager.java
A=appcompat/appcompat/src/main/java/androidx/appcompat/widget
gen appcompat "androidx/androidx main" $AX $A/AppCompatTextView.java $A/AppCompatEditText.java $A/AppCompatButton.java
F=autofill/autofill/src/main/java/androidx/autofill/inline
gen autofill "androidx/androidx main" $AX $F/common/BundledStyle.java $F/common/SlicedContent.java $F/common/ViewStyle.java $F/common/TextViewStyle.java $F/common/ImageViewStyle.java $F/UiVersions.java $F/v1/InlineSuggestionUi.java
T=tesseract4android/src/main/java/com/googlecode/tesseract/android
gen tesseract4android "adaptech-cz/Tesseract4Android 4.9.0" adaptech-cz/Tesseract4Android/4.9.0 $T/PageIterator.java $T/ResultIterator.java $T/TessBaseAPI.java
