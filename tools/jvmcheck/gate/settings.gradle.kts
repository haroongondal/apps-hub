// The jvmcheck compile gate (gate.sh). Subprojects:
//   :s-<name>            one androidx (or other Google Maven) stand-in set from tools/jvmcheck/android-stubs/<name>
//   :expo-modules-core   expo-modules-core's Kotlin and Java from node_modules, compiled for real
//   :<module folder>     every Expo module in the repo (apps/*/modules/*/android, packages/*/android), named as in
//                        the apps' Gradle builds so `project(':ai-hub-client')` resolves the same way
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
