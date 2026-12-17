// The jvmcheck compile gate (gate.sh). Subprojects:
//   :s-<name>            one androidx (or other Google Maven) stand-in set from tools/jvmcheck/android-stubs/<name>
//   :expo-modules-core   expo-modules-core's Kotlin and Java from node_modules, compiled for real
//   :<module folder>     every Expo module in the repo (apps/*/modules/*/android, packages/*/android), named as in
//                        the apps' Gradle builds so `project(':ai-hub-client')` resolves the same way
//   :expo, :expo-splash-screen   those packages' Android code from node_modules, which the apps' own code calls
//   :app-<app folder>    each app's own android/app/src/main (MainActivity, MainApplication, services, …)
rootProject.name = "jvmcheck-gate"
val repo = file(providers.gradleProperty("repo").get())
val jc = file(providers.gradleProperty("jc").get())
fun sub(name: String) { include(":$name"); project(":$name").projectDir = file("p/$name").also { it.mkdirs() } }
jc.resolve("android-stubs").listFiles().orEmpty().filter { it.isDirectory }.sortedBy { it.name }.forEach { sub("s-${it.name}") }
sub("expo-modules-core")
val modules = (repo.resolve("apps").listFiles().orEmpty().flatMap { it.resolve("modules").listFiles().orEmpty().toList() } +
  repo.resolve("packages").listFiles().orEmpty().toList())
  .map { it.resolve("android") }
  .filter { it.resolve("build.gradle").isFile && it.resolve("src/main").isDirectory }
modules.forEach { sub(it.parentFile.name) }
gradle.extra["gateModules"] = modules.associateBy { it.parentFile.name }
val nodePackages = listOf("expo", "expo-splash-screen").associateWith { name ->
  repo.resolve("node_modules/.pnpm").listFiles().orEmpty().filter { it.name.startsWith("$name@") }
    .map { it.resolve("node_modules/$name/android") }.firstOrNull { it.resolve("src/main").isDirectory }
}.filterValues { it != null }.mapValues { it.value!! }
nodePackages.keys.forEach { sub(it) }
gradle.extra["gateNodePackages"] = nodePackages
val apps = repo.resolve("apps").listFiles().orEmpty().map { it.resolve("android/app") }
  .filter { it.resolve("build.gradle").isFile && it.resolve("src/main").isDirectory }
apps.forEach { sub("app-${it.parentFile.parentFile.name}") }
gradle.extra["gateApps"] = apps.associateBy { "app-${it.parentFile.parentFile.name}" }
