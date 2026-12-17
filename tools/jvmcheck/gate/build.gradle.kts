// The jvmcheck compile gate: compiles ALL of an Expo module's src/main Kotlin and Java (nothing dropped) against
// the real Android framework (android-all at API 36), the real expo-modules-core and React Native, the module's real
// Maven Central libraries, and signature-only stand-ins for the Google Maven (androidx) classes. See README.md.
import org.jetbrains.kotlin.gradle.dsl.KotlinJvmProjectExtension
plugins { kotlin("jvm") version "2.1.20" apply false }

val repo = file(providers.gradleProperty("repo").get())
val jc = file(providers.gradleProperty("jc").get())
val lib = file(providers.gradleProperty("lib").get())
val gen = file(providers.gradleProperty("gen").get())
@Suppress("UNCHECKED_CAST")
val modules = gradle.extra["gateModules"] as Map<String, File>
@Suppress("UNCHECKED_CAST")
val nodePackages = gradle.extra["gateNodePackages"] as Map<String, File>
@Suppress("UNCHECKED_CAST")
val apps = gradle.extra["gateApps"] as Map<String, File>
val androidAll = lib.resolve("android-all-16-robolectric-13921718-2.jar")
val emc: File = repo.resolve("node_modules/.pnpm").listFiles().orEmpty()
  .firstOrNull { it.name.startsWith("expo-modules-core@") }?.resolve("node_modules/expo-modules-core/android")
  ?: error("gate: expo-modules-core is not in node_modules/.pnpm (run pnpm install)")

// deps-map.txt: `group:artifact  target…` where a target is `maven` (the declared coordinates, from Maven Central),
// `maven:g:a:v`, `lib:<jar name prefix>` (a jar fetch.sh put in the lib folder) or `stub:<name>` (android-stubs/<name>).
val depMap: Map<String, List<String>> = jc.resolve("gate/deps-map.txt").readLines()
  .map { it.substringBefore('#').trim() }.filter { it.isNotEmpty() }
  .associate { l -> l.split(Regex("\\s+")).let { it[0] to it.drop(1) } }

fun Project.target(config: String, t: String, declared: String?) {
  val d = dependencies
  when {
    t == "skip" -> {}
    t == "maven" -> d.add(config, declared!!.substringBefore('@'))
    t.startsWith("maven:") -> d.add(config, t.removePrefix("maven:"))
    t.startsWith("lib:") -> {
      val p = t.removePrefix("lib:")
      val jars = lib.listFiles().orEmpty().filter { it.name.startsWith("$p-") && it.name.endsWith(".jar") }
      if (jars.isEmpty()) throw GradleException("gate: no jar for $t in $lib (run fetch.sh)")
      d.add(config, files(jars))
    }
    t.startsWith("stub:") -> d.add(config, d.project(mapOf("path" to ":s-${t.removePrefix("stub:")}")))
    else -> throw GradleException("gate: bad target $t in deps-map.txt")
  }
}
fun Project.mapped(config: String, coords: String) {
  val ga = coords.split(':').take(2).joinToString(":")
  val ts = depMap[ga] ?: throw GradleException("gate: $path declares $coords, which has no line in deps-map.txt")
  ts.forEach { target(config, it, coords) }
}

// A Groovy build file without its comments; quoted text is kept (`include: '*/obj/*/x.so'` is not a comment).
fun stripComments(src: String): String {
  val out = StringBuilder(); var i = 0
  while (i < src.length) {
    val c = src[i]
    when {
      c == '"' || c == '\'' -> {
        val j = generateSequence(i + 1) { it + 1 }.first { it >= src.length || (src[it] == c && src[it - 1] != '\\') }
        out.append(src, i, minOf(j + 1, src.length)); i = j + 1
      }
      src.startsWith("//", i) -> i = src.indexOf('\n', i).let { if (it < 0) src.length else it }
      src.startsWith("/*", i) -> i = src.indexOf("*/", i + 2).let { if (it < 0) src.length else it + 2 }
      else -> { out.append(c); i++ }
    }
  }
  return out.toString()
}

// The dependencies a build.gradle declares (implementation, api, compileOnly; not test ones), mapped by deps-map.txt.
fun Project.declared(buildGradle: File) {
  val text = stripComments(buildGradle.readText())
  Regex("""(?m)^\s*(implementation|api|compileOnly)\s*\(?\s*(?:project\s*\(\s*['"]:([\w-]+)['"]\s*\)|["']([^"']+)["'])""")
    .findAll(text).forEach { m ->
      val (cfg, proj, coords) = m.destructured
      if (proj.isNotEmpty()) dependencies.add(cfg, dependencies.project(mapOf("path" to ":$proj")))
      else mapped(cfg, coords)
    }
}


subprojects {
  apply(plugin = "org.jetbrains.kotlin.jvm")
  // Google's mirror of Maven Central first: the same files, and it does not answer 429 as Central often does here.
  repositories { maven { url = uri("https://maven-central.storage-download.googleapis.com/maven2") }; mavenCentral() }
  extensions.configure<KotlinJvmProjectExtension> { jvmToolchain(21) }
  dependencies.add("compileOnly", files(androidAll))
  tasks.withType<JavaCompile>().configureEach { options.compilerArgs.add("-proc:none") }
  val src = extensions.getByType<SourceSetContainer>()["main"]
  val kotlinSrc = (extensions.getByName("kotlin") as org.jetbrains.kotlin.gradle.dsl.KotlinProjectExtension).sourceSets["main"].kotlin
  fun sources(vararg dirs: File) {
    val ds = dirs.filter { it.isDirectory }
    kotlinSrc.setSrcDirs(ds); src.java.setSrcDirs(ds); src.resources.setSrcDirs(emptyList<File>())
  }
  when {
    name.startsWith("s-") -> {
      val dir = jc.resolve("android-stubs/${name.removePrefix("s-")}")
      sources(dir)
      dir.resolve("api.txt").takeIf { it.isFile }?.readLines()?.map { it.substringBefore('#').trim() }?.filter { it.isNotEmpty() }
        ?.forEach { target("api", it, null) }
      // Stand-ins carry only signatures: they compile against Android and each other, never against module code.
    }
    name == "expo-modules-core" -> {
      sources(emc.resolve("src/main/java"), emc.resolve("src/withoutCompose"), gen.resolve(name))
      // expo-modules-core/android/build.gradle (3.0.30), without Compose; react-android is `implementation` there.
      depMap.getValue("@expo-modules-core").forEach { e ->
        val (cfg, t) = e.split('=', limit = 2)
        target(cfg, t, null)
      }
    }
    name.startsWith("app-") -> {
      // An app's own android/app: autolinking gives it every module its package.json lists, expo (and
      // expo-splash-screen when listed) and expo-modules-core; its build.gradle adds the rest, `files(...)` jars too.
      val app = apps.getValue(name)
      sources(app.resolve("src/main/java"), app.resolve("src/main/kotlin"), gen.resolve(name))
      val pkg = app.parentFile.parentFile.resolve("package.json").takeIf { it.isFile }?.readText().orEmpty()
      fun listed(n: String) = Regex("\"" + Regex.escape(n) + "\"\\s*:").containsMatchIn(pkg)
      dependencies.add("implementation", dependencies.project(mapOf("path" to ":expo-modules-core")))
      (modules.keys + nodePackages.keys).filter { it == "expo" || listed(it) }
        .forEach { dependencies.add("implementation", dependencies.project(mapOf("path" to ":$it"))) }
      gen.resolve("$name-libs").listFiles().orEmpty().filter { it.name.endsWith(".jar") }
        .forEach { dependencies.add("implementation", files(it)) }
      declared(app.resolve("build.gradle"))
    }
    name in nodePackages -> {
      val pkgDir = nodePackages.getValue(name)
      sources(pkgDir.resolve("src/main/java"), pkgDir.resolve("src/main/kotlin"), gen.resolve(name))
      dependencies.add("compileOnly", dependencies.project(mapOf("path" to ":expo-modules-core")))
      declared(pkgDir.resolve("build.gradle"))
    }
    else -> {
      val mod = modules.getValue(name)
      sources(mod.resolve("src/main/java"), mod.resolve("src/main/kotlin"), gen.resolve(name))
      // What expo-module-gradle-plugin adds to every module: compileOnly(project(":expo-modules-core")).
      dependencies.add("compileOnly", dependencies.project(mapOf("path" to ":expo-modules-core")))
      declared(mod.resolve("build.gradle"))
    }
  }
}
